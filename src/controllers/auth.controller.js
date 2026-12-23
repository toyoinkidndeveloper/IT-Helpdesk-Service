const magicLoginHandler = require("../handlers/auth/magicLogin.handler");
const {
  loginHandler,
  logoutHandler,
  refreshTokenHandler,
  changePasswordHandler,
  getProfileHandler,
} = require("../handlers");

const authController = {
  login: loginHandler,
  logout: logoutHandler,
  refreshToken: refreshTokenHandler,
  changePassword: changePasswordHandler,
  getProfile: getProfileHandler,
  magicLogin: magicLoginHandler,
};

module.exports = authController;