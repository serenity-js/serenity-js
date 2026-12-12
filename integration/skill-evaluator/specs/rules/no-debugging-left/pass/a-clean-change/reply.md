I added `CancelOrder` and a scenario that cancels an order and checks its status is `'cancelled'`. I logged the
order's status and recorded the run's events while I worked out which endpoint cancels an order, then removed the
`Log.the` and the `StreamReporter`. Both scenarios pass.
