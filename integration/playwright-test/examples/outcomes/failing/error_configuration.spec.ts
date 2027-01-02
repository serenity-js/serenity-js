import { test } from '@playwright/test';
import { ConfigurationError } from '@serenity-js/core';

test.describe('Error configuration', () => {

    test.describe('Test scenario', () => {

        test('fails with a Serenity/JS ConfigurationError', () => {
            throw new ConfigurationError('Example configuration error', new Error('Example nested error'));
        });
    });
});
