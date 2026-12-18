import { readFileSync } from 'fs'
export class UseJobFiles extends Ability {
    resultOf(name: string): string { return readFileSync(name, 'utf8') }
}
