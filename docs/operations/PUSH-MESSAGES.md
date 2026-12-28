# Sending a message to one user

`pnpm notify` sends one written message to one FitLog user. It appears in their notifications inside the app and, when they allow
it, as a push notification on their phone.

## Send one

```bash
pnpm notify
```

It asks for the person's email, a title (up to 80 characters) and the message (up to 500), shows you all three, and sends only when
you type `yes`. Then it says what happened:

| It says                                    | What it means                                                                                                                                                     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sent to 1 phone                            | Expo took it for delivery. It should show up in a few seconds. If it never does, the key in step 3 may belong to another Firebase project than the file in step 2 |
| They will see it only in the app           | None of their phones has notifications on, or they have an older version of FitLog                                                                                |
| Push is not set up on the server yet       | It is in the app. The push goes out by itself if you finish the setup below within 24 hours                                                                       |
| Not reached yet; the server will try again | Something failed for now, and the reason is a code. `INVALID_CREDENTIALS` means step 3 or 4 is missing or wrong                                                   |
| Not sent to 1 phone                        | It was refused or given up. The reason is a code                                                                                                                  |
| Still waiting to be sent                   | The server is busy. It goes out by itself                                                                                                                         |
| No longer has FitLog                       | That phone removed the app, so it was taken off the list                                                                                                          |
| Pushes are switched off                    | The `messaging` flag is off. The message is in the app                                                                                                            |
| The server cannot send it by itself        | The two Vault secrets under "How it works" are missing. Staging has had them since 27 December 2026                                                               |
| No active account has this email           | Check the address. It must be the one they sign in with                                                                                                           |

- Use it for service messages, not advertising: promotions need a separate consent.
- If it says it could not check, do not send it again: the message is saved and queued.
- One person at a time, on purpose. There is no "send to everyone".
- The text passes through Expo and Google and can show on a lock screen. Write nothing private: no health, body or payment details.
- It reaches the staging project, where the Play testers are. A production version waits until production exists.
- Once sent, a message cannot be taken back.
- A version of FitLog from before this feature counts the message as unread but does not show it.

## Set it up once

You need your Google and Expo accounts. All of it is free. Do the steps in order.

1. **Firebase.** At [console.firebase.google.com](https://console.firebase.google.com), add Firebase to a Google Cloud project (the
   one used for Google sign-in works). Add an **Android app** with the package name `com.haneefshaik.fitlog`, exactly.
2. **The app's file.** Download `google-services.json` for that app and put it in `apps/mobile/`. Git ignores it.
3. **The sending key.** In Firebase, Project settings → Service accounts → **Generate new private key**. On
   [expo.dev](https://expo.dev), open the `fitlog` project → Credentials → Android → add the application identifier
   `com.haneefshaik.fitlog` → **FCM V1 service account key** → upload the file. Then delete your copy: it is a secret.
4. **The server.** On expo.dev, create an access token. In the Supabase dashboard of the **staging** project, Edge Functions →
   Secrets, add `PUSH_TRANSPORT` with the value `expo`, and `EXPO_PUSH_ACCESS_TOKEN` with that token. Do not put either in the local
   `supabase/functions/.env`.
5. **Your Supabase token.** `pnpm notify` uses `SUPABASE_ACCESS_TOKEN` in `.env.ops`. If it says the token is refused, create a new
   one in the Supabase dashboard and replace it there.
6. **Deploy.** Merge this feature to `main`; the staging deploy adds the database change and the function.
7. **The app.** Build the Play bundle on your Mac with `scripts/staging/build-aab.mjs`. Its last lines must say `push messages: ON`.
   A bundle built by the GitHub release workflow has push **off**, because the file from step 2 is not there. Do not mix
   the two: a phone that updates to a bundle without push still counts as reachable but shows nothing.
8. **Try it.** Update FitLog on your phone, press **Turn on** on Today, and send yourself a message.

Step 8 is also the proof that goal OW-16 asks for.

## How it works

1. `member_message_send_v1` writes the message to the person's inbox and queues one push for each of their phones. Only the server's
   own key may call it.
2. The database calls `push-dispatch-v1` at once, and again each minute while a push is due. It uses the same two Vault secrets as
   `worker-v1` (`ai_worker_url`, `ai_worker_key`).
3. The function hands the push to Expo, which hands it to Google. A failed push is tried four times; after 24 hours it is dropped.
4. All other notices still carry only a general text, never their details.

Turning the `messaging` flag off stops pushes ([RUNBOOK.md](RUNBOOK.md)); messages still reach the inbox.
