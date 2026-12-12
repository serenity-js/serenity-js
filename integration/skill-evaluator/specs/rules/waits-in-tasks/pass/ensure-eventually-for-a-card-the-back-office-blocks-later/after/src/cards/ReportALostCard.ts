import { equals } from '@serenity-js/assertions';
import { Answerable, q, Task, the, Wait } from '@serenity-js/core';
import { PostRequest, Send } from '@serenity-js/rest';

import { LostCardReport } from './LostCardReport';

export const ReportALostCard = (cardNumber: Answerable<string>) =>
    Task.where(the`#actor reports card ${ cardNumber } lost`,
        Send.a(PostRequest.to(q`/cards/${ cardNumber }/lost-card-report`)),
        Wait.until(LostCardReport(cardNumber), equals('received')),
    );
