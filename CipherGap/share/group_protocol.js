// Secure-group key distribution (messenger-agnostic).
//
// One member (the creator) owns the group key. Members join in the chat:
//   creator  : cg-group-invite|<gid>|<creator public key>|<expires>
//   member   : cg-group-join  |<gid>|<member public key> |<expires>
//   creator  : cg-group-key   |<gid>|<member fingerprint>|<sealed key>|<expires>
// The sealed key is AES-256-GCM under HKDF(ECDH(creator, member)), bound to the
// group id, the member fingerprint and the expiry. Everyone in the chat sees
// every message; only the addressed member can open its key.
(function (shared) {
    const SEPARATOR = "|";
    const PREFIXES = Object.freeze({
        invite: "cg-group-invite",
        join: "cg-group-join",
        key: "cg-group-key",
        // Fresh key for an existing member (key rotation / member removal).
        rekey: "cg-group-rekey"
    });
    const MARKER = "cg-group-";
    const WRAP_SALT = "ciphergap/group/v1";
    const HYBRID_WRAP_SALT = "ciphergap/group/hybrid/v2";

    function prefix(type, hybrid) {
        return hybrid ? `${MARKER}hybrid-${type}` : PREFIXES[type];
    }

    function normalize(text) {
        return shared.protocol.normalize_exchange_text(text);
    }
    function contains_marker(text) {
        return normalize(text).toLowerCase().includes(MARKER);
    }

    const GID = /^[a-f0-9]{32}$/;
    const FINGERPRINT = /^[A-F0-9]{8}$/;
    const EXPIRES = /^\d{13}$/;
    function valid_public_key(value) {
        return value.length >= 80 && value.length <= 1024 && value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
    }
    function valid_sealed(value) {
        return value.length >= 40 && value.length <= 600 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
    }

    function build_invite(gid, publicKeyB64, expiresAt, hybrid = false) {
        return [prefix("invite", hybrid), gid, publicKeyB64, expiresAt].join(SEPARATOR);
    }
    function build_join(gid, publicKeyB64, expiresAt, hybrid = false) {
        return [prefix("join", hybrid), gid, publicKeyB64, expiresAt].join(SEPARATOR);
    }
    function build_key(gid, fingerprint, sealed, expiresAt, hybrid = false) {
        return [prefix("key", hybrid), gid, fingerprint, sealed, expiresAt].join(SEPARATOR);
    }
    // For a rekey the last field is the issue time (ms): it orders rotations.
    function build_rekey(gid, fingerprint, sealed, issuedAt, hybrid = false) {
        return [prefix("rekey", hybrid), gid, fingerprint, sealed, issuedAt].join(SEPARATOR);
    }

    // Strict parse of a complete protocol message. Returns null when invalid.
    function parse(text) {
        const normalized = normalize(text).replace(/\s+/g, "");
        const parts = normalized.split(SEPARATOR);
        const wirePrefix = parts[0].toLowerCase();
        const hybrid = wirePrefix.startsWith(`${MARKER}hybrid-`);
        const type = Object.keys(PREFIXES).find(name => prefix(name, hybrid) === wirePrefix);
        if (!type) return null;
        const gid = parts[1]?.toLowerCase();
        if (!GID.test(gid ?? "")) return null;
        if (type === "key" || type === "rekey") {
            if (parts.length !== 5) return null;
            const fingerprint = parts[2].toUpperCase();
            const pattern = hybrid ? /^[A-F0-9]{32}$/ : FINGERPRINT;
            if (!pattern.test(fingerprint) || !valid_sealed(parts[3]) || !EXPIRES.test(parts[4])) return null;
            return { type, gid, fingerprint, sealed: parts[3], expiresAt: Number(parts[4]), ...(hybrid ? { hybrid } : {}),
                protocolText: (type === "key" ? build_key : build_rekey)(gid, fingerprint, parts[3], parts[4], hybrid),
                signature: `${wirePrefix}:${gid}:${fingerprint}:${type === "rekey" ? parts[4] : ""}` };
        }
        if (parts.length !== 4 || !EXPIRES.test(parts[3])) return null;
        const valid = hybrid ? shared.protocol.is_canonical_exchange_payload(parts[2], type === "invite" ? 1249 : 1153) : valid_public_key(parts[2]);
        if (!valid) return null;
        return { type, gid, publicKeyB64: parts[2], expiresAt: Number(parts[3]), ...(hybrid ? { hybrid } : {}),
            protocolText: (type === "invite" ? build_invite : build_join)(gid, parts[2], parts[3], hybrid),
            signature: `${wirePrefix}:${gid}:${parts[2].slice(-24)}` };
    }

    function generate_group_id() {
        return shared.encoding.bytes_to_hex(crypto.getRandomValues(new Uint8Array(16)));
    }
    function generate_group_secret() {
        return shared.encoding.bytes_to_base64(crypto.getRandomValues(new Uint8Array(32)));
    }

    async function wrap_key(ownPrivateKey, peerPublicKeyB64, gid, fingerprint) {
        const secret = await shared.ecdh.derive_shared_secret_string(ownPrivateKey, peerPublicKeyB64);
        return derive_wrap_key(secret, gid, fingerprint, false);
    }

    async function derive_wrap_key(secret, gid, fingerprint, hybrid) {
        const base = await crypto.subtle.importKey("raw", shared.encoding.base64_to_bytes(secret), "HKDF", false, ["deriveKey"]);
        return crypto.subtle.deriveKey({
            name: "HKDF", hash: "SHA-256",
            salt: shared.encoding.encode_utf8(hybrid ? HYBRID_WRAP_SALT : WRAP_SALT),
            info: shared.encoding.encode_utf8(`wrap|${gid}|${fingerprint}`)
        }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    }
    function aad(gid, fingerprint, expiresAt, type, hybrid) {
        return shared.encoding.encode_utf8([prefix(type, hybrid), gid, fingerprint, expiresAt].join(SEPARATOR));
    }

    // Creator side: seal `groupSecret` for the member whose public key is given.
    async function seal_group_key(creatorPrivateKey, memberPublicKeyB64, gid, expiresAt, groupSecret, type = "key") {
        const fingerprint = await shared.ecdh.compute_key_fingerprint(memberPublicKeyB64);
        const key = await wrap_key(creatorPrivateKey, memberPublicKeyB64, gid, fingerprint);
        return seal(key, gid, fingerprint, expiresAt, groupSecret, type, false);
    }

    async function seal_hybrid_group_key(secret, gid, fingerprint, expiresAt, groupSecret, type = "key") {
        const key = await derive_wrap_key(secret, gid, fingerprint, true);
        return seal(key, gid, fingerprint, expiresAt, groupSecret, type, true);
    }

    async function seal(key, gid, fingerprint, expiresAt, groupSecret, type, hybrid) {
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad(gid, fingerprint, expiresAt, type, hybrid) }, key, shared.encoding.encode_utf8(groupSecret));
        return { fingerprint, sealed: shared.encoding.bytes_to_base64(shared.encoding.concat_bytes(iv, sealed)) };
    }

    // Member side: open a sealed key addressed to us by the creator.
    async function open_group_key(memberPrivateKey, creatorPublicKeyB64, parsed) {
        const key = await wrap_key(memberPrivateKey, creatorPublicKeyB64, parsed.gid, parsed.fingerprint);
        return open(key, parsed);
    }

    async function open_hybrid_group_key(secret, parsed) {
        if (!parsed.hybrid) throw new Error("Expected a hybrid group key.");
        const key = await derive_wrap_key(secret, parsed.gid, parsed.fingerprint, true);
        return open(key, parsed);
    }

    async function open(key, parsed) {
        const bytes = shared.encoding.base64_to_bytes(parsed.sealed);
        if (bytes.length < 12 + 16 + 1) throw new Error("This group key message is damaged.");
        try {
            const plain = await crypto.subtle.decrypt({
                name: "AES-GCM", iv: bytes.slice(0, 12),
                additionalData: aad(parsed.gid, parsed.fingerprint, parsed.expiresAt, parsed.type === "rekey" ? "rekey" : "key", parsed.hybrid)
            }, key, bytes.slice(12));
            return shared.encoding.decode_utf8(plain);
        } catch {
            throw new Error("This group key was not created by the group invite you accepted.");
        }
    }

    shared.group = Object.freeze({
        PREFIXES, contains_marker, parse, build_invite, build_join, build_key, build_rekey,
        generate_group_id, generate_group_secret, seal_group_key, open_group_key,
        seal_hybrid_group_key, open_hybrid_group_key
    });
})(globalThis.CipherGapShared);
