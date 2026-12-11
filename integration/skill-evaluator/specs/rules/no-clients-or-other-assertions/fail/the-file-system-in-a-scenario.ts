import { writeFileSync } from 'fs'
it('submits a job', () => { writeFileSync('jobs/job-1', '2 + 2') })
