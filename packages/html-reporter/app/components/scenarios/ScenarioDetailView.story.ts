import htm from 'htm';
import { h } from 'preact';
import { useState } from 'preact/hooks';

import type { ReportData } from '../../../src/cli/reporting/ReportData.js';
import { resolveRoute } from '../../router/resolveRoute.js';
import { routes } from '../../router/routes.js';
import { ScenarioDetailView } from './ScenarioDetailView.js';

const html = htm.bind(h);

type Props = Parameters<typeof ScenarioDetailView>[0];

export const Default = (props: Props): ReturnType<typeof ScenarioDetailView> => ScenarioDetailView(props);

/**
 * Routes the view's navigation through the report's route table, as the app does,
 * so selecting another run re-renders the mounted view with the new scenario ID.
 */
export function WithRouting(props: Props): ReturnType<typeof html> {
    const [ route, setRoute ] = useState(`/tests/${ props.scenarioId }`);

    // The story receives the subset of ReportData the scenario route reads: scenarios, history and specDirectory
    const match = resolveRoute(route, routes);
    const routedProps = match ? match.definition.data(props as unknown as ReportData, match.params) : {};

    return html`<${ScenarioDetailView} ...${props} ...${routedProps} onNavigate=${setRoute} />`;
}
