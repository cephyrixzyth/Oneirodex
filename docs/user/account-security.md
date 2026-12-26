# Two-factor sign-in and passkeys

Both are optional, and each member sets them up for their own account. Open the account menu and choose **Security**.

## Two-factor sign-in

With two-factor sign-in on, your password is not enough: signing in also asks for a six-digit code from an app on your phone.

1. Choose **Set up** and enter your current password.
2. Scan the picture with an authenticator app (Aegis, 2FAS, Google Authenticator, or the one in your password manager). If you cannot scan it, type in the key shown under it.
3. Enter the code the app shows and choose **Turn on**.
4. Save the ten recovery codes somewhere other than your phone. They are shown once.

A code works once and changes every 30 seconds. If codes are always refused, check that the phone sets its clock automatically.

**Lost your phone?** On the code page choose **Use a recovery code**. Each one works once. **New recovery codes** makes a fresh set and cancels the old one. With no codes left, ask an admin to choose **Clear two-factor** on your account under **Admin → Users**. An administrator who is locked out uses the [reset script](../admin/troubleshooting.md#locked-out-of-the-admin-account) with `--clear-two-factor`.

## Passkeys

A passkey signs you in with your fingerprint, face or device PIN. There is no password to type and no code to enter, because the device has checked it is you. Choose **Add a passkey**, then **Sign in with a passkey** on the sign-in page from then on.

- Browsers allow passkeys on an `https://` address with a name, such as `https://games.example.org`. On plain `http://`, or on an IP address, the option is not shown.
- A passkey belongs to the address it was made at. If the server moves to another name, add a new one there.
- Your password keeps working. Turn on two-factor sign-in as well if you want the password alone to stop being enough.
- An account can have ten. Remove one that you no longer use, or whose device you lost.

## What these do not cover

- **Single sign-on.** If you sign in through your identity provider, its own second step applies and Oneirodex does not ask again.
- **API tokens and device passwords.** The desktop companion, handhelds and RetroArch use tokens of their own, which you can revoke under **API tokens**.

Changing `SECRET_KEY` on the server makes authenticator codes stop working. Recovery codes and passkeys still work, so sign in with one and set the app up again.
