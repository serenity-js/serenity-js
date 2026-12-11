- `DispatchOrder` waits for the order to ship, for up to the default 5 seconds.
- I raised Mocha's `timeout` in `.mocharc.yml` from 5000 to 10000, so that a dispatch that never happens fails with
  the status the wait last saw, rather than Mocha's timeout.
