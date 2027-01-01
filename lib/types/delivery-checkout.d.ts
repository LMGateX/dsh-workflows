import { type DeliveryCheckout } from './controls/delivery-map-source.js';
/** The host authorizes the canonical local root and reads working bytes through its file provider. */
export declare function readCheckout(root: string, source: string, checkout: DeliveryCheckout, signal: AbortSignal, readWorking: () => Promise<string>): Promise<{
    text: string;
    token: string;
}>;
