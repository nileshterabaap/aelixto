# Backend functions
- Backend functions that fetch a person-supplied address use `_shared/safeFetch.ts` (public hosts only, every redirect re-checked) and decide who is calling with `_shared/caller.ts`; writes to a post need its owner or reuse the post's own saved link/picture, because these functions run with full database rights.
- A username is turned into its email only inside backend functions (`username-sign-in`), never returned to the app; `get_email_for_username` is callable by the backend alone, because usernames are public and emails are private.
- `delete-account` deletes a password account only with proof of the password (sent with the request, or a password sign-in within the last 10 minutes read from the session token), because a signed-in session alone may be stolen.
- `validate-post-source` re-checks a post only from its own saved link; non-owners must be able to see the post and are limited to one re-check per 10 minutes.
