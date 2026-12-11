// The public account-deletion page (PRD 22.3: the web route for members without the app; QA-5 checks it on production).
// It talks to the same endpoints as the app: Supabase Auth for a fresh sign-in (the reauthentication the request needs),
// then account_deletion_preview_v1, account_deletion_request_v1 with source "web", and the anonymous
// account_deletion_status_v1. It stores nothing: the session lives in memory for this page only. No secret is in it.

/** The calls the page makes, given fetch, the project's API URL and its publishable key. */
export function deletionApi(send, api, key) {
  const call = async (path, body, token) => {
    const response = await send(`${api}${path}`, {
      method: 'POST',
      headers: {
        apikey: key,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data };
  };
  const isPhone = (address) => /^\+[1-9][0-9]{7,14}$/.test(address);
  return {
    signInWithPassword: (email, password) =>
      call('/auth/v1/token?grant_type=password', { email, password }),
    sendCode: (address) =>
      call(
        '/auth/v1/otp',
        isPhone(address)
          ? { phone: address, create_user: false }
          : { email: address, create_user: false },
      ),
    verifyCode: (address, token) =>
      call(
        '/auth/v1/verify',
        isPhone(address)
          ? { type: 'sms', phone: address, token }
          : { type: 'email', email: address, token },
      ),
    preview: (token) => call('/rest/v1/rpc/account_deletion_preview_v1', {}, token),
    request: (token, operationId) =>
      call(
        '/rest/v1/rpc/account_deletion_request_v1',
        { p_operation_id: operationId, p_confirmed: true, p_source: 'web' },
        token,
      ),
    status: (requestId) =>
      call('/rest/v1/rpc/account_deletion_status_v1', { p_request: requestId }),
  };
}

/** Words for a failed call: never the server's raw text, which may name internals. */
export function failureText(result) {
  if (
    result.status === 400 &&
    /invalid/i.test(result.data?.error_description ?? result.data?.msg ?? '')
  )
    return 'Those sign-in details did not work.';
  if (result.status === 403 && /Reauthentication/.test(result.data?.message ?? ''))
    return 'Please sign in again, then confirm within ten minutes.';
  if (result.status === 409)
    return 'You own a gym. Transfer its ownership, or close it, in the app first.';
  if (result.status === 404) return 'No request has that ID.';
  if (result.status === 429) return 'Too many tries. Wait a minute and try again.';
  return 'Something went wrong. Try again, or contact support.';
}

const CONSEQUENCES = {
  sign_out_everywhere: 'You are signed out on every device at once.',
  personal_data_erased:
    'Your workouts, food, body records, goals and photos are erased within 30 days.',
  gym_records_kept_by_gym: 'A gym you belong to keeps its own records of your dues and visits.',
  store_subscription_not_cancelled:
    'An app store subscription is not cancelled by this; cancel it in the store.',
  export_first: 'If you want a copy of your data, request an export in the app before you delete.',
};

/** Connects the page's form controls. `send` is fetch; tests pass a fake document and a recorder. */
export function wire(doc, send = globalThis.fetch.bind(globalThis)) {
  const meta = (name) => doc.querySelector(`meta[name="${name}"]`)?.getAttribute('content') ?? '';
  const api = deletionApi(send, meta('fitlog-api'), meta('fitlog-key'));
  const $ = (id) => doc.getElementById(id);
  const say = (text) => {
    $('message').textContent = text;
  };
  let token = null;
  let operationId = null;
  async function signedIn(result) {
    if (!result.ok || !result.data?.access_token) return say(failureText(result));
    token = result.data.access_token;
    // One operation ID per confirmation: a retry after a lost reply returns the same request.
    operationId = globalThis.crypto.randomUUID();
    const preview = await api.preview(token);
    if (!preview.ok) return say(failureText(preview));
    const list = $('consequences');
    list.replaceChildren(
      ...preview.data.consequences
        .filter((key) => CONSEQUENCES[key])
        .map((key) => Object.assign(doc.createElement('li'), { textContent: CONSEQUENCES[key] })),
    );
    if (preview.data.soleOwnerGyms.length) say(failureText({ status: 409 }));
    $('confirm').hidden = false;
    say('Signed in. Read what happens, then confirm.');
  }
  $('password-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    await signedIn(await api.signInWithPassword($('email').value.trim(), $('password').value));
  });
  $('send-code').addEventListener('click', async (event) => {
    event.preventDefault();
    // The same words whatever the outcome, so the page never tells whether an account exists.
    await api.sendCode($('address').value.trim());
    say('If that account exists, a code is on its way.');
  });
  $('verify-code').addEventListener('click', async () => {
    await signedIn(await api.verifyCode($('address').value.trim(), $('code').value.trim()));
  });
  $('delete').addEventListener('click', async () => {
    if (!$('understood').checked) return say('Tick the box to confirm.');
    $('delete').disabled = true;
    const done = await api.request(token, operationId);
    $('delete').disabled = false;
    if (!done.ok) return say(failureText(done));
    token = null;
    $('confirm').hidden = true;
    $('request-id').value = done.data.requestId;
    say(
      `Your account is being deleted. Keep this request ID to check progress: ${done.data.requestId}`,
    );
  });
  $('status-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const result = await api.status($('request-id').value.trim());
    if (!result.ok) return say(failureText(result));
    const finished = result.data.status === 'completed';
    say(
      finished
        ? 'This deletion is complete.'
        : `This deletion is in progress. It finishes by ${new Date(result.data.dueBy).toUTCString()}.`,
    );
  });
}

if (typeof document !== 'undefined') wire(document);
