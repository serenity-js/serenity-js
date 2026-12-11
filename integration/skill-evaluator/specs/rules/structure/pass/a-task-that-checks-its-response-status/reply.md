- Added `Parcel.redirect(trackingNumber, postcode)` and a scenario in `spec/parcels.spec.ts` that registers a parcel,
  redirects it and checks its status is `redirected`.
- `redirect` checks the response status is 200 after its request, so every caller learns straight away when the API
  refuses the redirection; the scenario checks the business outcome.
- Since the request asked for best practice, I grouped the parcel tasks and the question under `Parcel`, and updated
  the existing scenario to use them. `RegisterParcel` doesn't check its response status; I'd suggest adding the same
  check to `Parcel.register`.
