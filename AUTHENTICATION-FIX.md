# Fixing “Authentication failed” during account creation

## Most likely cause

On hosted Supabase projects, **Confirm email** is normally enabled. Creating an account therefore triggers a confirmation email.

Supabase's built-in SMTP service only sends confirmation messages to email addresses that belong to members of the Supabase organization. A valid Gmail or Hotmail address that is not an organization member can fail with:

```text
email_address_not_authorized
```

This is not a Gmail-versus-Hotmail problem and it is not caused by the email address being fake.

## Development fix

1. Open the Supabase project dashboard.
2. Go to **Authentication → Sign In / Providers → Email**.
3. Keep the **Email** provider enabled.
4. Keep **Allow new users to sign up** enabled.
5. Turn **Confirm email** off.
6. Save the settings.
7. Go to **Authentication → Users** and remove the failed unconfirmed test account if it exists.
8. Create the account again in the mobile app.

With **Confirm email** disabled, newly created test accounts are implicitly confirmed and Supabase does not need to send a signup message.

## Production fix

For a real public application:

1. Configure **Authentication → Custom SMTP** using a provider such as Resend, Postmark, SendGrid, Brevo, or Amazon SES.
2. Turn **Confirm email** back on.
3. Add a mobile confirmation redirect under **Authentication → URL Configuration**.
4. Implement and test the confirmation deep-link flow in the mobile build.

## Other errors now explained by the app

Version 0.1.1 shows the Supabase error code and specific guidance for:

- `email_address_not_authorized`
- `email_provider_disabled`
- `signup_disabled`
- `weak_password`
- `email_exists` / `user_already_exists`
- `email_not_confirmed`
- `invalid_credentials`
- email and request rate limits
- invalid publishable keys
- network/configuration failures

## Password clarification

The password on the first screen is a new password for the **Arrumo account**. Never enter the password of the Gmail or Hotmail mailbox there.

After login, Gmail is connected separately through Google's OAuth screen. This MVP does not yet monitor Outlook/Hotmail inboxes.
