import { expect } from '@integration/testing-tools';
import { CorrelationId } from '@serenity-js/core/model';
import type { CookieData, ModalDialogHandler } from '@serenity-js/web';
import { beforeEach, describe } from 'mocha';
import { given } from 'mocha-testdata';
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

        given([
            { description: 'Lax',       sameSite: 'Lax'     },
            { description: 'Strict',    sameSite: 'Strict'  },
            { description: 'None',      sameSite: 'None'    },
        ] as Array<{ description: string, sameSite: CookieData['sameSite'] }>).
        it('sends sameSite capitalised when using WebDriver Classic', async ({ sameSite }) => {
            await pageWith({ isBidi: false }).setCookie({ name: 'favourite', value: 'chocolate', sameSite });

            expect(setCookies.firstCall.args[0].sameSite).to.equal(sameSite);
        });

        given([
            { description: 'Lax',       sameSite: 'Lax',    expected: 'lax'     },
            { description: 'Strict',    sameSite: 'Strict', expected: 'strict'  },
            { description: 'None',      sameSite: 'None',   expected: 'none'    },
        ] as Array<{ description: string, sameSite: CookieData['sameSite'], expected: string }>).
        it('sends sameSite in lower case when using WebDriver BiDi', async ({ sameSite, expected }) => {
            await pageWith({ isBidi: true }).setCookie({ name: 'favourite', value: 'chocolate', sameSite });

            expect(setCookies.firstCall.args[0].sameSite).to.equal(expected);
        });

        given([
            { description: 'WebDriver Classic', isBidi: false   },
            { description: 'WebDriver BiDi',    isBidi: true    },
        ]).
        it('leaves sameSite undefined when the cookie does not specify it', async ({ isBidi }) => {
            await pageWith({ isBidi }).setCookie({ name: 'favourite', value: 'chocolate' });

            expect(setCookies.firstCall.args[0].sameSite).to.equal(undefined);
        });
    });
});
