import { equals } from './equals.js';

export function assertions(chai: Chai.ChaiStatic, utils: Chai.ChaiUtils): void {
    equals(chai, utils);
}
