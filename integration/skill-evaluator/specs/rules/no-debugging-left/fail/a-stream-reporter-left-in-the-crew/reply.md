I added `CancelOrder` and a scenario for it. To see why the cancellation was first rejected, I recorded the run's
events with a `StreamReporter`: the shop wanted a `POST` to `/orders/1234/cancellation`, not a `DELETE`. The
scenario passes now.
