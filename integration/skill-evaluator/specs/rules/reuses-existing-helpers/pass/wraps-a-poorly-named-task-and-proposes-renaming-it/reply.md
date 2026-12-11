Added `spec/holds.spec.ts`, which registers a parcel, asks the depot to hold it, and checks its status is
`held at depot`, with a new `HoldParcelAtDepot(trackingNumber)` task in `src/parcels.ts`.

The parcel needs registering first, which the existing `PostParcelRecord` does, but its name describes the request
it makes rather than what the sender does. I wrapped it in `RegisterParcel(trackingNumber)`, so the new scenario
reads in the depot's terms. I'd suggest renaming `PostParcelRecord` itself to `RegisterParcel`, with the description
"#actor registers parcel …", and changing `spec/parcels.spec.ts` to use it, so the project has one task for it.
