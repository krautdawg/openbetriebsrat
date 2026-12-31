import { BRAND } from '../../shared/brand.ts';

/** The brand mark: a B whose ink stands at five sevenths (docs/design/logo.svg). The colours stay the same in both themes. */
export const Mark = () => <img className="mark" src={BRAND.logo} alt="" width="34" height="34" />;
