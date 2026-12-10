// A person's own picture, beside their name wherever they show: an inline image only (never an address
// to fetch, so a picture can't tell anyone who looked at it), square and small. The app shrinks a picked
// photo to 128 px before it gets here; the cap guards anything handed to the API.
const IMAGE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/
export const PERSON_PICTURE_MAX_CHARS = 40_000

export const isPersonPicture = (value: unknown): value is string => typeof value === 'string' && value.length <= PERSON_PICTURE_MAX_CHARS && IMAGE.test(value)
