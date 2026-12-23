// The app's entry. The widget task is registered first: Android runs this bundle with no screen to redraw a widget, so
// it cannot wait for a route to mount (AP-8).
import { registerWidgetTasks } from './src/features/widgets/platform';
import 'expo-router/entry';

registerWidgetTasks();
