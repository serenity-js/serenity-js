- `CollectParcel` waits for up to 5 seconds for the tracker to show the parcel as collected.
- `ParcelHistory` asks the tracker for the parcel's history.
- The new scenario sends the parcel, has it collected and checks its history: the wait and the three requests fit
  inside the project's Mocha timeout of 10 seconds.
