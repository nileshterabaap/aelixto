# Backend functions
- Backend functions that fetch a person-supplied address use `_shared/safeFetch.ts` (public hosts only, every redirect re-checked) and decide who is calling with `_shared/caller.ts`; writes to a post need its owner or reuse the post's own saved link/picture, because these functions run with full database rights.
