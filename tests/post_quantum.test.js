const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync } = require('node:fs');
const { runInThisContext } = require('node:vm');
const { join } = require('node:path');

for (const file of ['namespace', 'config', 'encoding', 'vendor/noble-pq', 'post_quantum', 'protocol', 'dh_crypto', 'group_protocol']) {
    const filename = join(__dirname, '../CipherGap/share', `${file}.js`);
    runInThisContext(readFileSync(filename, 'utf8'), { filename });
}

test('hybrid exchange is the default and rejects tampered acknowledgements', async () => {
    const { pq, protocol } = globalThis.CipherGapShared;
    const codec = protocol.get_exchange_codec();
    assert.equal(codec.id, 'exchange_hybrid_v2');
    const pair = pq.generate_keypair();
    const nonce = 'a'.repeat(32), expiresAt = 1796400000000;
    const start = protocol.build_start_exchange_message(nonce, pair.publicKeyB64, codec, expiresAt);
    assert.equal(protocol.parse_strict_exchange_message(start).codecId, codec.id);
    const response = await pq.answer_exchange(pair.publicKeyB64, nonce, expiresAt);
    const ack = protocol.build_ack_exchange_message(nonce, response.ackB64, codec, expiresAt);
    assert.equal(protocol.parse_strict_exchange_message(ack).codecId, codec.id);
    assert.equal(await pq.finish_exchange(pair, response.ackB64, nonce, expiresAt), response.secret);
    await assert.rejects(pq.finish_exchange(pair, response.ackB64, nonce, expiresAt + 1), /confirmation/);
    const tampered = (response.ackB64[0] === 'A' ? 'B' : 'A') + response.ackB64.slice(1);
    await assert.rejects(pq.finish_exchange(pair, tampered, nonce, expiresAt), /confirmation/);
    assert.equal(protocol.parse_strict_exchange_message(start.replace(/\|\d{13}$/, '')), null);
});

test('hybrid group delivery and rotation are bound to a single approved member and group', async () => {
    const { pq, group } = globalThis.CipherGapShared;
    const gid = group.generate_group_id(), expiresAt = 1796400000000;
    const pair = pq.generate_keypair();
    const invite = group.parse(group.build_invite(gid, pair.publicKeyB64, expiresAt, true));
    const member = pq.encapsulate(invite.publicKeyB64);
    const join = group.parse(group.build_join(gid, member.ciphertextB64, expiresAt, true));
    const approvedSecret = pq.decapsulate(pair.privateKeyB64, join.publicKeyB64);
    const stranger = pq.encapsulate(invite.publicKeyB64);
    const fingerprint = 'A'.repeat(32), root = group.generate_group_secret();
    for (const [type, build] of [['key', group.build_key], ['rekey', group.build_rekey]]) {
        const { sealed } = await group.seal_hybrid_group_key(approvedSecret, gid, fingerprint, expiresAt, root, type);
        const parsed = group.parse(build(gid, fingerprint, sealed, expiresAt, true));
        assert.equal(await group.open_hybrid_group_key(member.sharedSecret, parsed), root);
        await assert.rejects(group.open_hybrid_group_key(stranger.sharedSecret, parsed));
        await assert.rejects(group.open_hybrid_group_key(member.sharedSecret, { ...parsed, expiresAt: expiresAt + 1 }));
        await assert.rejects(group.open_hybrid_group_key(member.sharedSecret, { ...parsed, hybrid: false }));
    }
});
