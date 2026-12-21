// React Native's legacy XMLHttpRequest shim may silently follow redirects or
// buffer an entire page. Use the Expo redirect-aware streaming transport instead.
import { fetch } from 'expo/fetch';
export const djWebFetch=(url:string,options:RequestInit)=>fetch(url,options);
