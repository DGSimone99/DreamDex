import type { MemberOffense } from '../../engine/offense';
import type { Lang } from '../../i18n';
import { gameName, typeName } from '../../i18n/game';
import type { T } from '../AreaDetail';

/** Il nome di Tera o mossa Z del membro per i tooltip ("con Tera Fuoco"), null se non ne ha. */
export const onceName = ({ oneUse }: MemberOffense, t: T, lang: Lang): string | null => (!oneUse ? null
  : oneUse.kind === 'tera' ? t('detail.withTera', { type: typeName(oneUse.name, lang) }) : t('detail.withZ', { item: gameName('item', oneUse.name, lang) }));
