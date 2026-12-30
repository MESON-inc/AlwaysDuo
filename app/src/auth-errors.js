// Stable support codes shared by all builds. Never expose exception messages,
// URLs, server payloads or credentials to the renderer.
export const authCodes=Object.freeze({
  codeFormat:"1001",
  wrongCode:"1002",
  loginTimeout:"1003",
  loginRestart:"1004",
  loginChanged:"1005",
  googleExpired:"1006",
  loginNetwork:"4001",
  loginSlow:"4002",
  loginLimited:"1012",
  loginService:"4003",
  googleUnavailable:"1014",
  guestCheckFailed:"1020",
  loginDevice:"1021",
  loginEnrollment:"1022",
  loginStorage:"1023",
  loginBrowser:"1024",
  loginBusy:"1025",
  loginInactive:"1026",
  deleteOpenFailed:"1027",
  googleFailed:"9999"
});

export class AuthError extends Error {
  constructor(key,message=key){
    super(message);
    this.key=Object.hasOwn(authCodes,key)?key:"googleFailed";
  }
}

export function authFailure(action,error){
  if(!["googleStart","googlePreview","googleComplete","googleLogout"].includes(action))return null;
  return {authError:error instanceof AuthError?error.key:"googleFailed"};
}

export function requestError(error,fallback){
  if(error?.name==="TimeoutError" || error?.name==="AbortError")return new AuthError("loginSlow");
  if(error?.status===429)return new AuthError("loginLimited");
  if(error?.code==="registration_limited")return new AuthError("loginEnrollment");
  if(error instanceof TypeError && error.cause)return new AuthError("loginNetwork");
  return new AuthError(fallback);
}
