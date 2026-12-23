import { d, Expectation } from '../src/index.js';

export const isIdenticalTo = Expectation.define(
    'isIdenticalTo',
    expected => d`have value identical to ${ expected }`,
    <T>(actual: T, expected: T) =>
        actual === expected,
)
