const
    { actorCalled, Interaction, Task } = require('@serenity-js/core'),
    { Ensure, equals } = require('@serenity-js/assertions');

const Add = item =>
    Interaction.where(`#actor adds ${ item } to the basket`, actor => {
        // no-op, an interaction that always succeeds
    });

const ApplyDiscount = code =>
    Interaction.where(`#actor applies discount code ${ code }`, actor => {
        // no-op
    });

const PrepareBasket = () =>
    Task.where(`#actor prepares the basket`,
        Add('milk'),
        Add('bread'),
    );

const BuyGroceries = () =>
    Task.where(`#actor buys groceries`,
        PrepareBasket(),
        ApplyDiscount('SPRING'),
    );

describe('Shopping basket', () => {

    it('lets a customer buy groceries', () =>
        actorCalled('Alice').attemptsTo(
            BuyGroceries(),
            Ensure.that(2, equals(2)),
        ));

    it('rejects an incorrect total', () =>
        actorCalled('Bob').attemptsTo(
            Add('milk'),
            Ensure.that(1, equals(2)),
            Add('bread'),
        ));

    it('breaks when the till is offline', () =>
        actorCalled('Cathy').attemptsTo(
            Add('milk'),
            Interaction.where(`#actor pays at the till`, actor => {
                throw new Error('The till is offline');
            }),
        ));

    it.skip('applies a loyalty card');

    it('handles refunds @refunds @issues:SHOP-1,SHOP-2', () =>
        actorCalled('Dave').attemptsTo(
            Add('milk'),
        ));
});
