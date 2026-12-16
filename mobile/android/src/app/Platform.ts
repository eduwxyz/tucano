import TucanoPin from '../../modules/tucano-pin';
import { Pin } from '../core/Pin';

/**
 * What the core needs from the phone itself, hooked once at start (App.tsx): the pins of the
 * computers at home go to the native client (modules/tucano-pin), which fetch, XMLHttpRequest and
 * WebSocket all go through. (Kotlin's Pin.pinned on each OkHttp client.)
 */
export function installPlatform(): void {
  Pin.install = TucanoPin.setPins;
}
