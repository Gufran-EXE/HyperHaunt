import './styles.css';
import { App } from './ui/app';
import { loadStack } from './storage';

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app element');
new App(root, loadStack());
