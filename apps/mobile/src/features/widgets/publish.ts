import { redrawWidgets } from './platform';
import { createWidgetPublisher } from './publisher';
import { saveSnapshot } from './store';

/** The app's one widget publisher. */
export const widgetPublisher = createWidgetPublisher({ save: saveSnapshot, redraw: redrawWidgets });
