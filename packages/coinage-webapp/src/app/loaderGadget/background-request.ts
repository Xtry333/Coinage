import { HttpContext, HttpContextToken } from '@angular/common/http';

export const BACKGROUND_REQUEST = new HttpContextToken(() => false);
export const backgroundRequest = () => new HttpContext().set(BACKGROUND_REQUEST, true);
