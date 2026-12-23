import { expect } from '@integration/testing-tools';
import { CorrelationId } from '@serenity-js/core/model';
import type { CookieData, ModalDialogHandler } from '@serenity-js/web';
import { beforeEach, describe, it } from 'mocha';
import * as sinon from 'sinon';

import type { WebdriverIOBrowsingSession } from '../../../src/screenplay/models/WebdriverIOBrowsingSession.js';
import { WebdriverIOErrorHandler } from '../../../src/screenplay/models/WebdriverIOErrorHandler.js';
import { WebdriverIOPage } from '../../../src/screenplay/models/WebdriverIOPage.js';

describe('WebdriverIOPage', () => {

    describe('when setting a cookie', () => {

        let setCookies: sinon.SinonStub;

        beforeEach(() => {
            setCookies = sinon.stub().resolves();
        });

        function pageWith(options: { isBidi: boolean }): WebdriverIOPage {
            const session = {
                currentPage:            sinon.stub().resolves(),
                changeCurrentPageTo:    sinon.stub().resolves(),
            };

            return new WebdriverIOPage(
                session as unknown as WebdriverIOBrowsingSession,
                { isBidi: options.isBidi, setCookies } as unknown as WebdriverIO.Browser,
                {} as ModalDialogHandler,
                new WebdriverIOErrorHandler(),
                new CorrelationId('page-1'),
            );
        }

        const sameSiteValues: Array<CookieData['sameSite']> = [ 'Lax', 'Strict', 'None' ];

        sameSiteValues.forEach(sameSite => {

            it(`keeps sameSite "${ sameSite }" capitalised when using WebDriver Classic`, async () => {
                await pageWith({ isBidi: false }).setCookie({ name: 'favourite', value: 'chocolate', sameSite });

                expect(setCookies.firstCall.args[0].sameSite).to.equal(sameSite);
            });

            it(`converts sameSite "${ sameSite }" to lower case when using WebDriver BiDi`, async () => {
                await pageWith({ isBidi: true }).setCookie({ name: 'favourite', value: 'chocolate', sameSite });

                expect(setCookies.firstCall.args[0].sameSite).to.equal(sameSite.toLowerCase());
            });
        });

        [ true, false ].forEach(isBidi => {
            it(`leaves sameSite undefined when it's not specified and isBidi is ${ isBidi }`, async () => {
                await pageWith({ isBidi }).setCookie({ name: 'favourite', value: 'chocolate' });

                expect(setCookies.firstCall.args[0].sameSite).to.equal(undefined);
            });
        });
    });
});
