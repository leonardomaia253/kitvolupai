import React from 'react';
import { createRoot } from 'react-dom/client';
import Navigation from '../sections/site-navigation/App.jsx';
import Showcase from '../sections/component-showcase/App.jsx';

const navigation = document.getElementById('reference-navigation');
const showcase = document.getElementById('reference-showcase');
if (navigation) createRoot(navigation).render(<Navigation />);
if (showcase) createRoot(showcase).render(<Showcase />);
const syncTheme = () => navigation?.classList.toggle('dark', document.documentElement.classList.contains('dark'));
new MutationObserver(syncTheme).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
syncTheme();
