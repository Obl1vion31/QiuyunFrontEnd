import {initializeAnnualBoard} from './annual-board.js';

function initializeAnnualPlan() {
  const dataNode = document.getElementById('annual-data');
  if (!dataNode || dataNode.dataset.bound || !document.querySelector('.rvBody')) return;
  dataNode.dataset.bound = 'true';
  initializeAnnualBoard();
}
initializeAnnualPlan();
document.addEventListener('astro:page-load', initializeAnnualPlan);
