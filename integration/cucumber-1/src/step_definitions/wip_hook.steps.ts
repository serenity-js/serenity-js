import type { SupportCode } from 'cucumber';

export = function (this: SupportCode) {

    this.Before({ tags: ['@wip'] }, function () {
        return 'pending';
    });
};
