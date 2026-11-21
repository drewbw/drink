import { AppAlert } from './dialogs';

export function showPriceMarketUnavailable() {
  AppAlert.alert('Drink price market', 'Due to growing costs, this feature will be temporarily disabled.');
}
