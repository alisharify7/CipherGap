// CipherGap's wire key schedule around the pinned ML-KEM-768/P-256 hybrid KEM.
(function (shared) {
    const kem = shared.hybridKem;
    const { base64_to_bytes: decode, bytes_to_base64: encode, encode_utf8, concat_bytes } = shared.encoding;
    const KEM_CIPHERTEXT_BYTES = 1153;

    function random_bytes(length) {
        // Keep the content script's own view. Firefox can wrap the return value.
        const bytes = new Uint8Array(length);
        crypto.getRandomValues(bytes);
        return bytes;
    }

    function generate_keypair() {
        const seed = random_bytes(kem.lengths.seed);
        try {
            const { publicKey, secretKey } = kem.keygen(seed);
            try { return { publicKeyB64: encode(publicKey), privateKeyB64: encode(secretKey) }; }
            finally { secretKey.fill(0); }
        } finally { seed.fill(0); }
    }

    function encapsulate(publicKeyB64) {
        const randomness = random_bytes(kem.lengths.msgRand);
        try {
            const { cipherText, sharedSecret } = kem.encapsulate(decode(publicKeyB64), randomness);
            try { return { ciphertextB64: encode(cipherText), sharedSecret: encode(sharedSecret) }; }
            finally { sharedSecret.fill(0); }
        } finally { randomness.fill(0); }
    }

    function decapsulate(privateKeyB64, ciphertextB64) {
        const seed = decode(privateKeyB64);
        try {
            const sharedSecret = kem.decapsulate(decode(ciphertextB64), seed);
            try { return encode(sharedSecret); }
            finally { sharedSecret.fill(0); }
        } finally { seed.fill(0); }
    }

    async function exchange_keys(sharedSecret, publicKeyB64, ciphertextB64, nonce, expiresAt) {
        const transcript = await crypto.subtle.digest('SHA-256', encode_utf8(JSON.stringify([
            'ciphergap/exchange/hybrid/v2', nonce.toLowerCase(), expiresAt, publicKeyB64, ciphertextB64
        ])));
        const base = await crypto.subtle.importKey('raw', decode(sharedSecret), 'HKDF', false, ['deriveBits']);
        const bits = await crypto.subtle.deriveBits({
            name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: transcript
        }, base, 512);
        const proofKey = await crypto.subtle.importKey('raw', new Uint8Array(bits, 32, 32), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
        return { secret: encode(new Uint8Array(bits, 0, 32)), proofKey, transcript };
    }

    async function answer_exchange(publicKeyB64, nonce, expiresAt) {
        const { ciphertextB64, sharedSecret } = encapsulate(publicKeyB64);
        const { secret, proofKey, transcript } = await exchange_keys(sharedSecret, publicKeyB64, ciphertextB64, nonce, expiresAt);
        const proof = new Uint8Array(await crypto.subtle.sign('HMAC', proofKey, transcript));
        return { secret, ackB64: encode(concat_bytes(decode(ciphertextB64), proof)) };
    }

    async function finish_exchange(pair, ackB64, nonce, expiresAt) {
        try {
            const ack = decode(ackB64);
            if (ack.length !== KEM_CIPHERTEXT_BYTES + 32) throw new Error('Invalid acknowledgement size.');
            const ciphertextB64 = encode(ack.subarray(0, KEM_CIPHERTEXT_BYTES));
            const sharedSecret = decapsulate(pair.privateKeyB64, ciphertextB64);
            const { secret, proofKey, transcript } = await exchange_keys(sharedSecret, pair.publicKeyB64, ciphertextB64, nonce, expiresAt);
            if (await crypto.subtle.verify('HMAC', proofKey, ack.subarray(KEM_CIPHERTEXT_BYTES), transcript)) return secret;
        } catch { /* Malformed and unauthenticated packets take the same path. */ }
        throw new Error('Hybrid key confirmation failed.');
    }

    shared.pq = Object.freeze({ generate_keypair, encapsulate, decapsulate, answer_exchange, finish_exchange });
})(globalThis.CipherGapShared);
