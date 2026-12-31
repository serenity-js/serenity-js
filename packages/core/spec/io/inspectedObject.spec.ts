import util from 'node:util';

import { describe, it } from 'mocha';

import { type InspectContext, inspectedObject } from '../../src/io/index.js';
import { expect } from '../expect.js';

class Example {
    name = 'Alice';
    age = 42;
    greet = () => 'hello';

    [util.inspect.custom] = inspectedObject(this);
}

describe('inspectedObject', () => {

    it('describes an object by the type name and the values of its fields, sorted by name', () => {
        expect(util.inspect(new Example())).to.equal([
            'Example {',
            '  age: 42',
            "  name: 'Alice'",
            '}',
        ].join('\n'));
    });

    it('leaves out the fields that are functions, and the fields that are not allowed', () => {
        class Restricted {
            name = 'Alice';
            age = 42;

            [util.inspect.custom] = inspectedObject(this, [ 'name' ]);
        }

        expect(util.inspect(new Restricted())).to.equal([
            'Restricted {',
            "  name: 'Alice'",
            '}',
        ].join('\n'));
    });

    it('describes an object with no fields by its type name alone', () => {
        class Empty {
            [util.inspect.custom] = inspectedObject(this, []);
        }

        expect(util.inspect(new Empty())).to.equal('Empty { }');
    });

    it('can be called from a custom inspect function, with the options Node.js gives it', () => {
        class Custom {
            name = 'Alice';

            [util.inspect.custom](depth: number, options: InspectContext, inspect: typeof util.inspect): string {
                return inspectedObject(this)(depth, options, inspect);
            }
        }

        expect(util.inspect(new Custom())).to.equal("Custom {\n  name: 'Alice'\n}");
    });
});
