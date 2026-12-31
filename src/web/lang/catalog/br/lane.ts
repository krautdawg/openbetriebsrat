/** The shape of a lane's web catalog. The type makes English cover exactly the German keys. */
export const laneTexts = <const D extends Record<string, string>>(t: { de: D; en: { [K in keyof D]: string } }) => t;
