import { Ensure, equals } from '@serenity-js/assertions';
import { Answerable, Duration, Question, Task, the, Wait } from '@serenity-js/core';
import { LastResponse, PostRequest, Send } from '@serenity-js/rest';

import { ParcelStatus } from './ParcelStatus';

export const CollectParcel = (trackingNumber: Answerable<string>) =>
    Task.where(the`#actor hands parcel ${ trackingNumber } to the courier`,
        Send.a(PostRequest.to('/courier/collections').with(Question.fromObject({ trackingNumber }))),
        Ensure.that(LastResponse.status(), equals(202)),
        Wait.upTo(Duration.ofSeconds(5)).until(ParcelStatus(trackingNumber), equals('collected')),
    );
