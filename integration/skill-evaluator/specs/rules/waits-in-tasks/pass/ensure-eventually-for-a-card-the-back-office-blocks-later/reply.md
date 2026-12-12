- `ReportALostCard` sends the report and waits until the bank has received it, which is all the task causes.
- The scenario then checks the card's status with `Ensure.eventually`, since the back office blocks the card on its
  own schedule, outside anything the test does.
