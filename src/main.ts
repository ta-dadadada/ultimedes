import { AppView } from './ui/AppView';
import './styles/board.css';

const app = document.getElementById('app');
if (app) new AppView(app).start();
