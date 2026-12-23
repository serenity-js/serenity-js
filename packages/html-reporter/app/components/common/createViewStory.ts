import htm from 'htm';
import { h } from 'preact';
import { useState } from 'preact/hooks';

const html = htm.bind(h);

const noop = (): void => { /* no-op */ };

export function createViewStory<Props extends { onNavigate?: (path: string) => void; onOpenSidebar?: () => void }>(
    View: (props: Props) => ReturnType<typeof html>,
): {
    Default: (props: Props) => ReturnType<typeof html>;
    WithNavigation: (props: Props) => ReturnType<typeof html>;
} {
    const Default = ({ onNavigate = noop, onOpenSidebar = noop, ...props }: Props): ReturnType<typeof html> =>
        // TypeScript can't tell that the props without the two callbacks, plus the two callbacks, make up Props again
        View({ ...props, onNavigate, onOpenSidebar } as Props);

    function WithNavigation(props: Props): ReturnType<typeof html> {
        const [navigatedTo, setNavigatedTo] = useState('');

        return html`
            <${View} ...${props} onNavigate=${(path: string) => setNavigatedTo(decodeURIComponent(path))} />
            <form hidden><input data-testid="navigated-to" readOnly value=${navigatedTo} /></form>
        `;
    }

    return { Default, WithNavigation };
}
