import data from '../../../../fixtures/decisions.json'
import { Message, parseJSON } from '../Models'

export { data }

// Decode the same wire text as the iPhone. TypeScript infers optional undefined
// properties on heterogeneous arrays in imported JSON, which are absent on the wire.
export const cardMessage = (value: unknown): Message => Message.decode(parseJSON(JSON.stringify(value)))
