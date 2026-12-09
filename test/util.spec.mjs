import assert from 'assert';
import { gzipSync } from 'zlib';
import { arraysEqual, unGzip } from '../src/util.mjs';

describe('util.mjs', function() {
    describe('arraysEqual', function() {
        it('should return true for equal arrays', function() {
            assert.equal(arraysEqual([], []), true);
            assert.equal(arraysEqual([23], [23]), true);
        });

        it('should return false for unequal objects', function() {
            assert.equal(arraysEqual([], [23]), false);
            assert.equal(arraysEqual([23], [42]), false);
            assert.equal(arraysEqual([23], ["23"]), false);
            assert.equal(arraysEqual([23,42], [23]), false);
        });
    });

    describe('unGzip', function() {
        it('decompresses gzip data', function() {
            const gzip = new Uint8Array(gzipSync(Buffer.from('<svg/>')));
            assert.equal(new TextDecoder().decode(unGzip(gzip)), '<svg/>');
        });

        it('rejects a decompressed size the compressed data can\'t hold', function() {
            const gzip = new Uint8Array(gzipSync(Buffer.from('<svg/>')));
            new DataView(gzip.buffer, gzip.byteOffset).setUint32(gzip.byteLength - 4, 0xFFFFFFFF, true);
            assert.throws(() => unGzip(gzip), /decompressed size/);
        });
    });
});
