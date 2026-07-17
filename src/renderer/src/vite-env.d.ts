/// <reference types="vite/client" />

import type { ProjectDocsApi } from '../../shared/types';

declare global {
  interface Window {
    projectDocs?: ProjectDocsApi;
  }

}
