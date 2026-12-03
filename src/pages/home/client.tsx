import '../../assets/css/common.less';
import '../../components/header/style.less';
import './components/footer/style.less';
import './components/sidebar/style.less';
import './style.less';

import { hydrateIslands } from '../../runtime/hydrate.js';
import { counterIsland } from './islands/counter/index.js';

hydrateIslands([counterIsland]);
