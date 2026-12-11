I logged the order's status with `Log.the(OrderStatus('1234'))`, before the check, and ran the scenario. The status
is `'pending'`, not `'confirmed'`: the scenario checks it before the warehouse has confirmed the order.
