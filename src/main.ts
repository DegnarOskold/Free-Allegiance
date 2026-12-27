import './styles/main.css';
import { GameApp } from './ui/gameApp';

const root = document.getElementById('app');
if (root) {
  new GameApp(root);
}
