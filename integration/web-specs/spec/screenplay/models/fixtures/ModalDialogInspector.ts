import type { QuestionAdapter } from '@serenity-js/core';
import { By, PageElement, Text } from '@serenity-js/web';

export class ModalDialogInspector {
    static trigger = () =>
        PageElement.located(By.id('trigger')).describedAs('the modal dialog trigger');

    static result = (): QuestionAdapter<string> =>
        Text.of(PageElement.located(By.id('result'))).describedAs('result');
}
