import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { brief } from './identity-harness.mjs';
import { addMember, linkMember, createGym } from './gym-fixtures.mjs';
import { invokedDirectly, localDatabase } from './local-stack.mjs';
import {
  activeMember,
  adminRows,
  applyOk,
  applyRefused,
  localDate,
  message,
  operation,
  runPlanSuite,
} from './plans-harness.mjs';

// MB-6, private progress photos and the personal image quota (PRD 11.1, 18.1; AC44 storage part; 003 3.4). Real uploads to
// the private personal-images bucket of a disposable replay, through the personal-image-url-v1 Edge Function, which is the
// only path: members hold no storage policy and never sign a URL. The quota checks seed synthetic asset rows close to 1 GiB
// or 2,000 assets with the service role, then race reservations: a burst of parallel HTTP requests, and a deterministic pair
// of database sessions in which the first holds its reservation open while the second asks. Every account, row and object
// is synthetic and removed afterwards.

const MIB = 1_048_576;
const GIB = 1_073_741_824;
const MAX_OBJECT = 5 * MIB;
const FUNCTION = '/functions/v1/personal-image-url-v1';
const JPEG_HEAD = Buffer.from([
  ...[0xff, 0xd8],
  ...[
    0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01,
    0x00, 0x00,
  ],
  ...[0xff, 0xc0, 0x00, 0x0b, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01, 0x01, 0x11, 0x00],
  ...[0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00],
]);
/** Synthetic JPEG bytes of exactly `n` bytes: SOI, a JFIF segment, a frame header, a scan header, filler and EOI (the server
 * walks it all). */
const imageBytes = (n, head = JPEG_HEAD) => {
  const bytes = Buffer.alloc(n, 0xab);
  head.copy(bytes, 0);
  bytes.set([0xff, 0xd9], n - 2);
  return bytes;
};
/** A JPEG whose APP1 segment carries Exif (a TIFF header, where a GPS IFD would sit), as a phone camera writes it. */
const exifJpeg = (n) => {
  const exif = Buffer.concat([Buffer.from('Exif\0\0MM\0*', 'latin1'), Buffer.alloc(30)]);
  const app1 = Buffer.concat([Buffer.from([0xff, 0xe1, 0, exif.length + 2]), exif]);
  return imageBytes(n, Buffer.concat([JPEG_HEAD.subarray(0, 2), app1, JPEG_HEAD.subarray(2)]));
};
/** Synthetic PNG bytes of exactly `n` bytes: signature, IHDR, IDAT filler, then IEND (the server walks every chunk). */
const pngBytes = (n) => {
  const bytes = Buffer.alloc(n, 0x11);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(bytes, 0);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(n - 57, 33);
  bytes.write('IDAT', 37, 'latin1');
  bytes.writeUInt32BE(0, n - 12);
  bytes.write('IEND', n - 8, 'latin1');
  return bytes;
};
const jwtPayload = (token) =>
  JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));

export async function suite({ h, check, ids, gyms, target, options, send }) {
  const db = localDatabase({
    projectDir: options.projectDir,
    expectedApiUrl: options.expectedApiUrl ?? target.apiUrl,
  });
  let members = 0;
  const fresh = (label) => activeMember(h, `photo-${label}-${members++}`, ids);
  const rpc = (member, name, args = {}) => h.rpc(name, args, member.token);
  /** The Edge Function as a member (or anyone holding `token`). */
  async function edge(token, action, assetId) {
    const response = await send(`${target.apiUrl}${FUNCTION}`, {
      method: 'POST',
      headers: {
        apikey: target.publishableKey,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ action, assetId }),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { ok: response.ok, status: response.status, data };
  }
  const edgeOk = async (member, action, assetId) => {
    const out = await edge(member.token, action, assetId);
    assert.equal(out.ok, true, `${action}: ${out.status} ${JSON.stringify(out.data)}`);
    return out.data;
  };
  const intent = (
    member,
    bytes,
    { type = 'image/jpeg', variant = 'original', op = randomUUID() } = {},
  ) =>
    rpc(member, 'upload_intent_v1', {
      p_operation_id: op,
      p_bytes: bytes,
      p_content_type: type,
      p_purpose: 'progress_photo',
      p_variant: variant,
    });
  const intentOk = async (member, bytes, extra) => {
    const out = await intent(member, bytes, extra);
    assert.equal(out.ok, true, `upload_intent_v1: ${brief(out)} ${message(out)}`);
    return out.data;
  };
  /** PUT through the signed upload URL the Edge Function issued. */
  async function put(signedPath, bytes, type = 'image/jpeg') {
    const response = await send(`${target.apiUrl}${signedPath}`, {
      method: 'PUT',
      headers: { 'Content-Type': type },
      body: bytes,
    });
    return { ok: response.ok, status: response.status, text: await response.text() };
  }
  /** Reserve, upload and finalize one image; returns the finalize result and the asset id. */
  async function uploadImage(
    member,
    size,
    {
      reserve = size,
      type = 'image/jpeg',
      putType = type,
      variant = 'original',
      body = type === 'image/png' ? pngBytes(size) : imageBytes(size),
    } = {},
  ) {
    const reserved = await intentOk(member, reserve, { type, variant });
    const url = await edgeOk(member, 'upload', reserved.assetId);
    const sent = await put(url.signedPath, body, putType);
    assert.equal(sent.ok, true, `upload: ${sent.status} ${sent.text}`);
    return {
      assetId: reserved.assetId,
      objectPath: reserved.objectPath,
      uploadPath: url.signedPath,
      finalized: await edgeOk(member, 'finalize', reserved.assetId),
    };
  }
  const usage = async (member) => {
    const out = await rpc(member, 'image_usage_v1');
    assert.equal(out.ok, true, brief(out));
    return out.data;
  };
  const storedObject = async (path) =>
    (
      await db.psql([
        '-At',
        '-c',
        `select count(*) from storage.objects where bucket_id = 'personal-images' and name = '${path.replace(/'/g, '')}'`,
      ])
    ).stdout.trim() === '1';
  /** Ages the upload URLs signed for these assets past their 7,200 s life and the 300 s margin (the Storage API cannot
   * revoke one). */
  async function endUploadUrls(...assetIds) {
    const out = await h.call(`/rest/v1/assets?id=in.(${assetIds.join(',')})`, {
      method: 'PATCH',
      admin: true,
      body: { upload_signed_at: new Date(Date.now() - 7_501_000).toISOString() },
    });
    assert.equal(out.ok, true, `ending upload URLs: ${brief(out)}`);
  }
  /** Synthetic live assets (rows only) that hold `bytesEach` each, to bring a member close to a limit. */
  async function seed(member, count, bytesEach) {
    const rows = Array.from({ length: count }, () => {
      const id = randomUUID();
      return {
        id,
        owner_id: member.id,
        object_path: `${member.id}/${id}`,
        purpose: 'progress_photo',
        variant: 'original',
        content_type: 'image/jpeg',
        reserved_bytes: bytesEach,
        bytes: bytesEach,
        status: 'active',
        operation_id: randomUUID(),
        request_hash: 'seed',
        expires_at: new Date().toISOString(),
      };
    });
    for (let i = 0; i < rows.length; i += 500) {
      const out = await h.call('/rest/v1/assets', {
        method: 'POST',
        admin: true,
        body: rows.slice(i, i + 500),
        headers: { Prefer: 'return=minimal' },
      });
      assert.equal(out.ok, true, `seeding assets: ${brief(out)}`);
    }
  }
  const photo = (member, assetId, values = {}) =>
    operation(member, 'photo.save', randomUUID(), 0, {
      assetId,
      thumbnailAssetId: null,
      takenOn: localDate(member.timezone),
      view: 'front',
      label: '',
      caption: '',
      ...values,
    });

  // ---------------------------------------------------------------- private storage, signed URLs
  try {
    await check(
      'a progress photo is reserved, uploaded to its one key, finalized at its real size and read back only through a 300-second signed URL',
      async () => {
        const a = await fresh('round-trip');
        const reserved = await intentOk(a, 2 * MIB);
        assert.equal(reserved.objectPath, `${a.id}/${reserved.assetId}`);
        assert.equal(
          reserved.usage.bytes,
          2 * MIB,
          'the reservation holds space before any upload',
        );
        const up = await edgeOk(a, 'upload', reserved.assetId);
        assert.match(up.signedPath, /^\/storage\/v1\/object\/upload\/sign\/personal-images\//);
        const image = imageBytes(1_500_000);
        assert.equal((await put(up.signedPath, image)).ok, true);
        const done = await edgeOk(a, 'finalize', reserved.assetId);
        assert.equal(done.status, 'active');
        assert.equal(
          done.bytes,
          1_500_000,
          'finalize takes the size of the stored object, not the reservation',
        );
        assert.equal(
          (await usage(a)).bytes,
          1_500_000,
          'the reservation is adjusted to the real size',
        );
        const saved = photo(a, reserved.assetId, { view: 'side', caption: 'Week 4' });
        await applyOk(h, a, saved);
        const [row] = await adminRows(h, 'progress_photos', `id=eq.${saved.entityId}`);
        assert.deepEqual(
          [row.view, row.caption, row.taken_on],
          ['side', 'Week 4', localDate(a.timezone)],
        );
        const down = await edgeOk(a, 'download', reserved.assetId);
        assert.equal(down.expiresIn, 300);
        const token = new URL(`${target.apiUrl}${down.signedPath}`).searchParams.get('token');
        const claims = jwtPayload(token);
        assert.equal(claims.exp - claims.iat, 300, 'the signed URL lives 300 seconds');
        const fetched = await send(`${target.apiUrl}${down.signedPath}`);
        assert.equal(fetched.ok, true);
        assert.equal(
          Buffer.from(await fetched.arrayBuffer()).equals(image),
          true,
          'the same bytes come back',
        );
      },
    );

    await check(
      'there is no public URL and no member storage path: public reads, direct reads, self-signing and direct uploads all fail',
      async () => {
        const a = await fresh('no-direct');
        const { objectPath } = await uploadImage(a, 200_000);
        const anonymous = await send(
          `${target.apiUrl}/storage/v1/object/public/personal-images/${objectPath}`,
        );
        assert.equal(anonymous.ok, false, 'the bucket has no public URL');
        const direct = await send(
          `${target.apiUrl}/storage/v1/object/authenticated/personal-images/${objectPath}`,
          {
            headers: { apikey: target.publishableKey, Authorization: `Bearer ${a.token}` },
          },
        );
        assert.equal(direct.ok, false, 'the owner cannot read the object directly either');
        const selfSigned = await send(
          `${target.apiUrl}/storage/v1/object/sign/personal-images/${objectPath}`,
          {
            method: 'POST',
            headers: {
              apikey: target.publishableKey,
              Authorization: `Bearer ${a.token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ expiresIn: 31_536_000 }),
          },
        );
        assert.equal(
          selfSigned.ok,
          false,
          'a member cannot sign their own object for any lifetime',
        );
        const sneak = await send(
          `${target.apiUrl}/storage/v1/object/personal-images/${a.id}/${randomUUID()}`,
          {
            method: 'POST',
            headers: {
              apikey: target.publishableKey,
              Authorization: `Bearer ${a.token}`,
              'Content-Type': 'image/jpeg',
            },
            body: imageBytes(1000),
          },
        );
        assert.equal(sneak.ok, false, 'an upload without a reservation is refused');
        const [bucket] = (
          await db.psql([
            '-At',
            '-c',
            "select public from storage.buckets where id = 'personal-images'",
          ])
        ).stdout
          .trim()
          .split('\n');
        assert.equal(bucket, 'f');
      },
    );

    await check(
      "another member, a gym owner the photo's owner is linked to, and anonymous callers get no URL and cannot touch the image",
      async () => {
        const a = await fresh('owner');
        const staff = await fresh('staff');
        const gymId = await createGym(h, staff, gyms);
        await linkMember(h, await addMember(h, gymId, staff), a);
        const { assetId } = await uploadImage(a, 100_000);
        const save = photo(a, assetId);
        await applyOk(h, a, save);
        for (const action of ['download', 'upload', 'finalize', 'purge']) {
          const out = await edge(staff.token, action, assetId);
          assert.equal(out.ok, false, `staff ${action}`);
          assert.equal(
            out.status,
            404,
            `staff ${action}: another member's image is not found (${JSON.stringify(out.data)})`,
          );
        }
        const anonymous = await edge(target.publishableKey, 'download', assetId);
        assert.equal(anonymous.ok, false, 'anonymous');
        const unsigned = await send(`${target.apiUrl}${FUNCTION}`, {
          method: 'POST',
          body: JSON.stringify({ action: 'download', assetId }),
        });
        assert.equal(unsigned.ok, false, 'no session');
        assert.deepEqual(
          (await h.call(`/rest/v1/assets?id=eq.${assetId}`, { token: staff.token })).data,
          [],
        );
        assert.deepEqual(
          (await h.call(`/rest/v1/progress_photos?id=eq.${save.entityId}`, { token: staff.token }))
            .data,
          [],
        );
        await applyRefused(
          h,
          staff,
          operation(staff, 'photo.delete', save.entityId, 1, {}),
          '42501',
          'staff delete the photo',
        );
        await applyRefused(
          h,
          staff,
          photo(staff, assetId),
          '22023',
          "staff attach the member's image",
        );
        const bad = await edge(a.token, 'download', 'not-an-id');
        assert.equal(bad.status, 400);
        assert.equal((await edgeOk(a, 'download', assetId)).expiresIn, 300, 'the owner still can');
      },
    );

    /**
     * Two database sessions as the member, as PostgREST runs them: the first reserves and holds its transaction open for three
     * seconds, the second asks one second later. Without the per-member lock both would see the same free space.
     */
    async function race(member, bytes) {
      const claims = JSON.stringify({
        sub: member.id,
        role: 'authenticated',
        session_id: jwtPayload(member.token).session_id,
      });
      const session = (sleep) =>
        new Promise((resolve) => {
          const started = Date.now();
          const child = spawn(
            'docker',
            [
              'exec',
              '-i',
              db.container,
              'psql',
              '-U',
              'postgres',
              '-d',
              'postgres',
              '-X',
              '-At',
              '-v',
              'ON_ERROR_STOP=1',
            ],
            {
              stdio: ['pipe', 'pipe', 'pipe'],
            },
          );
          let out = '';
          let err = '';
          child.stdout.on('data', (d) => (out += d));
          child.stderr.on('data', (d) => (err += d));
          child.on('close', (code) =>
            resolve({ code, out: out.trim(), err: err.trim(), ms: Date.now() - started }),
          );
          child.stdin.end(
            `begin;\nselect set_config('request.jwt.claims', '${claims}', true) is not null;\nset local role authenticated;\n` +
              `select public.upload_intent_v1('${randomUUID()}'::uuid, ${bytes}, 'image/jpeg') ->> 'status';\n` +
              (sleep ? `select pg_sleep(${sleep});\n` : '') +
              'commit;\n',
          );
        });
      const first = session(3);
      await new Promise((r) => setTimeout(r, 1000));
      const second = await session(0);
      return { first: await first, second };
    }

    // ---------------------------------------------------------------- the quota
    await check(
      'AC44: two sessions racing for the last free bytes: the second waits for the first and is refused (deterministic)',
      async () => {
        const a = await fresh('race-bytes');
        await seed(a, 204, MAX_OBJECT);
        await seed(a, 1, 3 * MIB);
        assert.equal((await usage(a)).bytes, GIB - MIB, 'exactly 1 MiB is free');
        const { first: one, second } = await race(a, MIB);
        assert.equal(one.code, 0, one.err);
        assert.match(one.out, /reserved/);
        assert.notEqual(second.code, 0, `the second reservation must be refused: ${second.out}`);
        assert.match(second.err, /Photo storage is full/);
        assert.ok(second.ms >= 1500, `the second session waited for the first (${second.ms} ms)`);
        assert.equal((await usage(a)).bytes, GIB, 'exactly 1 GiB is held, never more');
      },
    );

    await check(
      'AC44: two sessions racing for the last asset slot (1,999 held): the second waits for the first and is refused (deterministic)',
      async () => {
        const a = await fresh('race-slot');
        await seed(a, 1999, 1);
        const { first, second } = await race(a, 1000);
        assert.equal(first.code, 0, first.err);
        assert.match(first.out, /reserved/);
        assert.notEqual(second.code, 0, `the second reservation must be refused: ${second.out}`);
        assert.match(second.err, /Photo storage is full/);
        assert.ok(second.ms >= 1500, `the second session waited for the first (${second.ms} ms)`);
        assert.equal((await usage(a)).assets, 2000, 'exactly 2,000 images are held, never more');
      },
    );

    await check(
      'AC44: a burst of ten parallel reservations for the last asset slot gives exactly one',
      async () => {
        const a = await fresh('race-count');
        await seed(a, 1999, 1);
        const results = await Promise.all(Array.from({ length: 10 }, () => intent(a, 1)));
        const won = results.filter((r) => r.ok);
        assert.equal(
          won.length,
          1,
          `exactly one reservation: ${results.map((r) => r.status).join(',')}`,
        );
        for (const r of results.filter((x) => !x.ok)) {
          assert.equal(r.status, 409);
          assert.equal(r.data.hint, 'STORAGE_LIMIT_REACHED');
          assert.deepEqual(JSON.parse(r.data.details).assets, 2000, 'the refusal shows the usage');
        }
        assert.equal((await usage(a)).assets, 2000);
      },
    );

    await check(
      'AC44: a burst of eight parallel 1 MiB reservations with 4 MiB free gives exactly four',
      async () => {
        const a = await fresh('race-burst');
        await seed(a, 204, MAX_OBJECT);
        assert.equal((await usage(a)).bytes, GIB - 4 * MIB);
        const results = await Promise.all(Array.from({ length: 8 }, () => intent(a, MIB)));
        assert.equal(results.filter((r) => r.ok).length, 4, results.map((r) => r.status).join(','));
        assert.equal((await usage(a)).bytes, GIB);
      },
    );

    await check(
      'at most ten open reservations; an expired one holds nothing; a replay returns the same reservation',
      async () => {
        const a = await fresh('intents');
        const ops = [];
        for (let i = 0; i < 10; i++) {
          const op = randomUUID();
          ops.push(op);
          await intentOk(a, 1000, { op });
        }
        const eleventh = await intent(a, 1000);
        assert.equal(eleventh.status, 429);
        assert.equal(eleventh.data.hint, 'QUOTA_EXCEEDED');
        const again = await intentOk(a, 1000, { op: ops[0] });
        const changed = await intent(a, 2000, { op: ops[0] });
        assert.equal(changed.data?.code, '22023', 'a reused operation id with other input');
        const [first] = await adminRows(h, 'assets', `operation_id=eq.${ops[0]}`);
        assert.equal(again.assetId, first.id, 'a replay returns the same reservation');
        const patch = await h.call(`/rest/v1/assets?id=eq.${first.id}`, {
          method: 'PATCH',
          admin: true,
          body: { expires_at: new Date(Date.now() - 1000).toISOString() },
        });
        assert.equal(patch.ok, true);
        assert.equal((await usage(a)).openIntents, 9, 'an expired reservation holds nothing');
        await intentOk(a, 1000);
        const late = await edge(a.token, 'upload', first.id);
        assert.equal(late.status, 404, 'no upload URL for an expired reservation');
        // A reservation the member gives up is cancelled through purge: nothing was stored, and its slot frees at once.
        assert.equal((await usage(a)).openIntents, 10);
        const [second] = await adminRows(h, 'assets', `operation_id=eq.${ops[1]}`);
        const cancelled = await edgeOk(a, 'purge', second.id);
        assert.equal(cancelled.status, 'deleted');
        assert.equal((await usage(a)).openIntents, 9, 'a cancelled reservation holds nothing');
        assert.equal((await adminRows(h, 'assets', `id=eq.${second.id}`))[0].bytes, null);
        const tooBig = await intent(a, MAX_OBJECT + 1);
        assert.equal(tooBig.status, 413);
        for (const args of [
          { p_bytes: 0 },
          { p_content_type: 'image/gif' },
          { p_purpose: 'gym_receipt' },
          { p_variant: 'poster' },
        ]) {
          const out = await rpc(a, 'upload_intent_v1', {
            p_operation_id: randomUUID(),
            p_bytes: 10,
            p_content_type: 'image/jpeg',
            p_purpose: 'progress_photo',
            p_variant: 'original',
            ...args,
          });
          assert.equal(out.ok, false, JSON.stringify(args));
        }
        assert.equal(
          (
            await h.rpc('upload_intent_v1', {
              p_operation_id: randomUUID(),
              p_bytes: 10,
              p_content_type: 'image/jpeg',
            })
          ).ok,
          false,
          'anonymous',
        );
      },
    );

    await check(
      'finalize rejects what no longer fits, the wrong type or an expired upload, and deletes the object at once',
      async () => {
        const a = await fresh('finalize');
        await seed(a, 204, MAX_OBJECT);
        await seed(a, 1, 2 * MIB);
        // 2 MiB free: reserve 1 MiB, upload 2.5 MiB -> no longer fits.
        const over = await uploadImage(a, 2.5 * MIB, { reserve: MIB });
        assert.equal(over.finalized.status, 'rejected');
        assert.match(over.finalized.reason, /storage is full/i);
        assert.equal(await storedObject(over.objectPath), false, 'the rejected object is deleted');
        assert.equal((await adminRows(h, 'assets', `id=eq.${over.assetId}`))[0].status, 'deleted');
        assert.equal(
          (await usage(a)).bytes,
          GIB - 2 * MIB + MAX_OBJECT,
          'its upload URL is still alive, so its key holds 5 MiB',
        );
        await endUploadUrls(over.assetId);
        const wrongType = await uploadImage(a, 1000, { type: 'image/png', putType: 'image/jpeg' });
        assert.equal(wrongType.finalized.status, 'rejected');
        assert.equal(await storedObject(wrongType.objectPath), false);
        await endUploadUrls(wrongType.assetId);
        // The bucket takes no object over 5 MiB, so no upload URL can store more than its key holds.
        const roomy = await fresh('finalize-big');
        const bigIntent = await intentOk(roomy, MIB);
        const bigUrl = await edgeOk(roomy, 'upload', bigIntent.assetId);
        const big = await put(bigUrl.signedPath, imageBytes(MAX_OBJECT + 1));
        assert.equal(big.ok, false, `an object over 5 MiB is refused by the bucket: ${big.status}`);
        assert.equal(await storedObject(bigIntent.objectPath), false);
        assert.equal(
          (await put(bigUrl.signedPath, imageBytes(MAX_OBJECT))).ok,
          true,
          'exactly 5 MiB',
        );
        assert.equal((await edgeOk(roomy, 'finalize', bigIntent.assetId)).status, 'active');
        const reserved = await intentOk(a, 1000);
        const url = await edgeOk(a, 'upload', reserved.assetId);
        assert.equal((await put(url.signedPath, imageBytes(1000))).ok, true);
        await h.call(`/rest/v1/assets?id=eq.${reserved.assetId}`, {
          method: 'PATCH',
          admin: true,
          body: { expires_at: new Date(Date.now() - 1000).toISOString() },
        });
        const expired = await edgeOk(a, 'finalize', reserved.assetId);
        assert.equal(expired.status, 'rejected');
        assert.equal(await storedObject(reserved.objectPath), false);
        await endUploadUrls(reserved.assetId);
        const missing = await intentOk(a, 1000);
        const nothing = await edge(a.token, 'finalize', missing.assetId);
        assert.equal(nothing.ok, false, 'finalize without an upload is refused');
        assert.equal(
          (await usage(a)).bytes,
          GIB - 2 * MIB + 1000,
          'only the open reservation holds space',
        );
      },
    );

    await check(
      'at the limit the member can still view and delete; space returns only once the object is confirmed gone',
      async () => {
        const a = await fresh('full');
        const kept = await uploadImage(a, 300_000);
        const save = photo(a, kept.assetId);
        await applyOk(h, a, save);
        await seed(a, 1999, 1);
        assert.equal((await intent(a, 1)).status, 409, 'full');
        assert.equal(
          (await edgeOk(a, 'download', kept.assetId)).expiresIn,
          300,
          'existing photos stay viewable at the limit',
        );
        await applyRefused(
          h,
          a,
          operation(a, 'photo.save', save.entityId, 1, {
            assetId: randomUUID(),
            thumbnailAssetId: null,
            takenOn: localDate(a.timezone),
            view: 'front',
            label: '',
            caption: '',
          }),
          '22023',
          'replacing the image of a photo',
        );
        const early = await rpc(a, 'asset_purge_target_v1', { p_asset_id: kept.assetId });
        assert.equal(
          early.data?.code,
          '40001',
          'a live photo image is not deleted behind its photo',
        );
        const deleted = await applyOk(h, a, operation(a, 'photo.delete', save.entityId, 1, {}));
        assert.deepEqual(deleted.assets, [kept.assetId]);
        assert.equal((await usage(a)).assets, 2000, 'a deleting image still holds its space');
        const cheat = await rpc(a, 'asset_purged_v1', { p_asset_id: kept.assetId });
        assert.equal(cheat.ok, false, 'quota is not released while the object is stored');
        assert.equal(
          (await edge(a.token, 'download', kept.assetId)).status,
          404,
          'no new URL for a deleted photo',
        );
        const purged = await edgeOk(a, 'purge', kept.assetId);
        assert.equal(purged.status, 'deleted');
        assert.equal(await storedObject(kept.objectPath), false);
        assert.equal(
          (await usage(a)).assets,
          2000,
          'its upload URL is alive, so its key still holds a slot',
        );
        assert.equal((await intent(a, 1)).status, 409);
        await endUploadUrls(kept.assetId);
        assert.equal(
          (await usage(a)).assets,
          1999,
          'the space returns after confirmed deletion and once no upload URL can fill the key',
        );
        assert.equal((await intent(a, 1)).ok, true, 'and a new upload fits');
      },
    );

    await check(
      "photo.save needs the member's own finalized original; custom views need a label; edits change only the details",
      async () => {
        const a = await fresh('photo');
        const b = await fresh('photo-other');
        const original = await uploadImage(a, 50_000);
        const thumb = await uploadImage(a, 5_000, { variant: 'thumbnail' });
        const open = await intentOk(a, 1000);
        const theirs = await uploadImage(b, 1000);
        for (const [values, why] of [
          [{ assetId: open.assetId }, 'an image not yet finalized'],
          [{ assetId: theirs.assetId }, "another member's image"],
          [{ assetId: thumb.assetId }, 'a thumbnail as the original'],
          [{ thumbnailAssetId: original.assetId }, 'the original as its own thumbnail'],
          [{ view: 'custom' }, 'a custom view without a label'],
          [{ view: 'front', label: 'Flex' }, 'a label on a standard view'],
          [{ view: 'top' }, 'an unknown view'],
          [{ caption: 'x'.repeat(501) }, 'a caption over 500 characters'],
          [{ takenOn: 'yesterday' }, 'a date that is a word'],
          [{ extra: true }, 'an unknown field'],
        ])
          await applyRefused(h, a, photo(a, original.assetId, values), '22023', why);
        const save = photo(a, original.assetId, {
          thumbnailAssetId: thumb.assetId,
          view: 'custom',
          label: 'Flex',
          caption: 'Start',
        });
        await applyOk(h, a, save);
        await applyRefused(
          h,
          a,
          photo(a, original.assetId),
          '22023',
          'an image already used by a photo',
        );
        await applyOk(
          h,
          a,
          operation(a, 'photo.save', save.entityId, 1, { ...save.payload, caption: 'Day one' }),
        );
        const [row] = await adminRows(h, 'progress_photos', `id=eq.${save.entityId}`);
        assert.deepEqual(
          [row.caption, row.revision, row.thumbnail_asset_id],
          ['Day one', 2, thumb.assetId],
        );
        await applyRefused(
          h,
          a,
          operation(a, 'photo.save', save.entityId, 1, save.payload),
          '40001',
          'a stale base',
        );
      },
    );

    await check(
      'finalize reads the file itself: the media signature must match and Exif or XMP location metadata is refused; nothing unchecked is activated',
      async () => {
        const a = await fresh('content');
        const located = await uploadImage(a, 20_000, { body: exifJpeg(20_000) });
        assert.equal(located.finalized.status, 'rejected', 'a JPEG with Exif (where GPS lives)');
        assert.match(located.finalized.reason, /location metadata/);
        assert.equal(await storedObject(located.objectPath), false, 'the located photo is deleted');
        const fake = await uploadImage(a, 20_000, { body: Buffer.alloc(20_000, 0x41) });
        assert.equal(
          fake.finalized.status,
          'rejected',
          'bytes that are no JPEG, sent as image/jpeg',
        );
        assert.equal(await storedObject(fake.objectPath), false);
        const png = await uploadImage(a, 20_000, { type: 'image/png' });
        assert.equal(png.finalized.status, 'active', 'a plain PNG');
        // The verdict comes only from the Edge Function: a member can neither finalize unchecked bytes nor give the verdict.
        const reserved = await intentOk(a, 1000);
        const url = await edgeOk(a, 'upload', reserved.assetId);
        assert.equal((await put(url.signedPath, exifJpeg(1000))).ok, true);
        const direct = await rpc(a, 'finalize_upload_v1', { p_asset_id: reserved.assetId });
        assert.equal(direct.ok, false, 'finalize without the check');
        assert.equal(direct.status, 403);
        const self = await rpc(a, 'image_content_checked_v1', {
          p_asset_id: reserved.assetId,
          p_ok: true,
        });
        assert.equal(self.ok, false, 'a member cannot record the verdict');
        assert.ok(
          [401, 403].includes(self.status),
          `refused for lack of privilege: ${self.status}`,
        );
        assert.equal(self.data?.code, '42501');
        const service = await h.call('/rest/v1/rpc/image_content_checked_v1', {
          method: 'POST',
          admin: true,
          body: { p_asset_id: randomUUID(), p_ok: true },
        });
        assert.equal(
          service.status,
          404,
          'the service role reaches it (an unknown image is not found)',
        );
        assert.equal(
          (await adminRows(h, 'assets', `id=eq.${reserved.assetId}`))[0].status,
          'reserved',
        );
        assert.equal((await edgeOk(a, 'finalize', reserved.assetId)).status, 'rejected');
        // The verdict names the object it was given on: another object at the same key is not activated by it.
        const verdictFor = (assetId) =>
          h.call('/rest/v1/rpc/image_content_checked_v1', {
            method: 'POST',
            admin: true,
            body: { p_asset_id: assetId, p_ok: true },
          });
        const swapped = await intentOk(a, 20_000);
        const swapUrl = await edgeOk(a, 'upload', swapped.assetId);
        assert.equal((await put(swapUrl.signedPath, imageBytes(20_000))).ok, true);
        const verdict = await verdictFor(swapped.assetId);
        assert.equal(verdict.ok, true, `the verdict on the clean file: ${brief(verdict)}`);
        const removed = await h.call('/storage/v1/object/personal-images', {
          method: 'DELETE',
          admin: true,
          body: { prefixes: [swapped.objectPath] },
        });
        assert.equal(removed.ok, true, `emptying the key: ${brief(removed)}`);
        assert.equal(
          (await put(swapUrl.signedPath, exifJpeg(20_000))).ok,
          true,
          'the live URL fills the emptied key',
        );
        const swappedFinalize = await rpc(a, 'finalize_upload_v1', { p_asset_id: swapped.assetId });
        assert.equal(swappedFinalize.status, 403, 'the verdict was given on another object');
        // A reservation the member purges is closed at once: it can never be checked or finalized again.
        assert.equal(
          (await rpc(a, 'asset_purge_target_v1', { p_asset_id: swapped.assetId })).ok,
          true,
        );
        assert.equal(
          (await adminRows(h, 'assets', `id=eq.${swapped.assetId}`))[0].status,
          'rejected',
        );
        assert.equal(
          (await verdictFor(swapped.assetId)).status,
          404,
          'no verdict for a closed reservation',
        );
        assert.equal((await edgeOk(a, 'purge', swapped.assetId)).status, 'deleted');
      },
    );

    await check(
      'AC44: a stored object counts whatever its row says (expired, cancelled, rejected) until its owner purges it',
      async () => {
        const a = await fresh('orphans');
        const expired = await intentOk(a, 1000);
        const late = await edgeOk(a, 'upload', expired.assetId);
        assert.equal((await put(late.signedPath, imageBytes(300_000))).ok, true);
        const patch = await h.call(`/rest/v1/assets?id=eq.${expired.assetId}`, {
          method: 'PATCH',
          admin: true,
          body: { expires_at: new Date(Date.now() - 1000).toISOString() },
        });
        assert.equal(patch.ok, true);
        assert.deepEqual(
          [(await usage(a)).bytes, (await usage(a)).assets, (await usage(a)).openIntents],
          [300_000, 1, 0],
          'never finalized and expired: the object still holds its size',
        );
        const cancelled = await intentOk(a, 1000);
        const kept = await edgeOk(a, 'upload', cancelled.assetId);
        assert.equal((await edgeOk(a, 'purge', cancelled.assetId)).status, 'deleted');
        assert.deepEqual(
          [(await usage(a)).bytes, (await usage(a)).assets],
          [300_000 + MAX_OBJECT, 2],
          'a cancelled reservation whose upload URL lives holds 5 MiB and a slot',
        );
        const sent = await put(kept.signedPath, imageBytes(200_000));
        assert.equal(sent.ok, true, 'the Storage API cannot revoke the URL');
        assert.equal((await usage(a)).bytes, 500_000, 'an object sent after the cancel counts');
        const rejected = await uploadImage(a, 1000, { body: Buffer.alloc(1000, 0x41) });
        assert.equal(rejected.finalized.status, 'rejected');
        const resent = await put(rejected.uploadPath, imageBytes(100_000));
        assert.equal(resent.ok, true);
        assert.equal((await usage(a)).bytes, 600_000, 'objects re-sent after a rejection count');
        for (const id of [expired.assetId, cancelled.assetId, rejected.assetId])
          assert.equal((await edgeOk(a, 'purge', id)).status, 'deleted');
        assert.deepEqual(
          [(await usage(a)).bytes, (await usage(a)).assets],
          [3 * MAX_OBJECT, 3],
          'purged, but each live upload URL could store another 5 MiB',
        );
        await endUploadUrls(expired.assetId, cancelled.assetId, rejected.assetId);
        assert.deepEqual(
          [(await usage(a)).bytes, (await usage(a)).assets],
          [0, 0],
          'purged and no live URL: free again',
        );
        for (const path of [expired.objectPath, cancelled.objectPath, rejected.objectPath])
          assert.equal(await storedObject(path), false);
      },
    );
    await check(
      'AC44: cancelling or letting reservations lapse frees no room an upload URL could still fill, so the cap holds',
      async () => {
        const a = await fresh('url-holds');
        await seed(a, 203, MAX_OBJECT); // 9 MiB free
        const urls = [];
        for (;;) {
          const reserved = await intent(a, 1);
          if (!reserved.ok) {
            assert.equal(reserved.status, 409, `then the cap refuses: ${brief(reserved)}`);
            break;
          }
          const url = await edgeOk(a, 'upload', reserved.data.assetId);
          assert.equal((await edgeOk(a, 'purge', reserved.data.assetId)).status, 'deleted');
          urls.push(url.signedPath);
          assert.ok(
            urls.length <= 2,
            'each cancelled URL holds 5 MiB, so at most two fit in 9 MiB',
          );
        }
        assert.equal(urls.length, 2);
        const held = (await usage(a)).bytes;
        assert.equal(held, 205 * MAX_OBJECT);
        for (const path of urls) assert.equal((await put(path, imageBytes(MAX_OBJECT))).ok, true);
        assert.equal(
          (await usage(a)).bytes,
          held,
          'filling every kept URL stores no more than was held',
        );
        const lapsed = await intent(a, 1);
        assert.equal(lapsed.status, 409);
      },
    );
  } finally {
    // Cleanup: photos and assets reference each other and the accounts; objects go through the service role.
    const filter = encodeURIComponent(`in.(${ids.join(',')})`);
    const objects = await db.psql([
      '-At',
      '-c',
      `select name from storage.objects where bucket_id = 'personal-images' and split_part(name, '/', 1) in (${ids.map((id) => `'${id}'`).join(',') || "''"})`,
    ]);
    const names = objects.stdout.trim().split('\n').filter(Boolean);
    if (names.length) {
      const removed = await h.call('/storage/v1/object/personal-images', {
        method: 'DELETE',
        admin: true,
        body: { prefixes: names },
      });
      assert.equal(removed.ok, true, `removing ${names.length} fixture objects: ${brief(removed)}`);
    }
    for (const table of ['progress_photos', 'assets']) {
      const out = await h.call(`/rest/v1/${table}?owner_id=${filter}`, {
        method: 'DELETE',
        admin: true,
      });
      assert.equal(out.ok, true, `${table} cleanup: ${brief(out)}`);
    }
  }
}

export const main = (options) => runPlanSuite('photos', suite, options);
if (invokedDirectly(import.meta.url)) {
  const [projectDir, expectedApiUrl] = process.argv.slice(2);
  process.exitCode = await main(projectDir ? { projectDir, expectedApiUrl } : {});
}
