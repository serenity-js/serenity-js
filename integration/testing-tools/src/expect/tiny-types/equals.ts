import { isTinyType, TinyType } from 'tiny-types';

export function equals(chai: Chai.ChaiStatic, utils: Chai.ChaiUtils): void {
    const Assertion = chai.Assertion;

    function tinyTypeEquals(_super: (this: Chai.AssertionStatic, ...args: unknown[]) => void) {
        return function assertTinyTypes(this: Chai.AssertionStatic, another: TinyType) {

            const object = this._obj;
            return object && isTinyType(object) ? this.assert(
                object.equals(another),
                `expected #{this} to equal #{exp} but got #{act}`,
                `expected #{this} to not equal #{exp} but got #{act}`,
                another.toString(),
                object.toString(),
            ) : Reflect.apply(_super, this, arguments);
        };
    }

    Assertion.overwriteMethod('equal',  tinyTypeEquals);
    Assertion.overwriteMethod('equals', tinyTypeEquals);
    Assertion.overwriteMethod('eq',     tinyTypeEquals);
}
