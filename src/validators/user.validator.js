const USERNAME_REGEX = /^[a-zA-Z0-9 .,\-_]+$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const validateUsername = (rawUsername, errors) => {
  const cleanUsername = typeof rawUsername === "string" ? rawUsername.trim() : "";

  if (!cleanUsername) {
    errors.push("Username harus diisi");
  } else if (cleanUsername.length < 3) {
    errors.push("Username minimal 3 karakter");
  } else if (cleanUsername.length > 100) {
    errors.push("Username maksimal 100 karakter");
  } else if (!USERNAME_REGEX.test(cleanUsername)) {
    errors.push(
      "Username hanya boleh mengandung huruf, angka, spasi, titik (.), koma (,), tanda hubung (-), dan underscore (_)"
    );
  }

  return cleanUsername;
};

const createUserValidator = (req, res, next) => {
  const { username, fullName, email, password, roleId } = req.body || {};
  const errors = [];

  const cleanUsername = validateUsername(username, errors);
  const cleanFullName = typeof fullName === "string" ? fullName.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim() : "";

  if (!cleanFullName) {
    errors.push("Nama lengkap harus diisi");
  } else if (cleanFullName.length < 2) {
    errors.push("Nama lengkap minimal 2 karakter");
  }

  if (!cleanEmail) {
    errors.push("Email harus diisi");
  } else if (!EMAIL_REGEX.test(cleanEmail)) {
    errors.push("Format email tidak valid");
  }

  if (!password) {
    errors.push("Password harus diisi");
  } else if (String(password).length < 6) {
    errors.push("Password minimal 6 karakter");
  }

  const parsedRoleId = parseInt(roleId, 10);
  if (roleId === undefined || roleId === null || roleId === "") {
    errors.push("Role harus diisi");
  } else if (Number.isNaN(parsedRoleId) || parsedRoleId <= 0) {
    errors.push("Role ID harus berupa angka yang valid");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      status: "error",
      message: "Validasi gagal",
      data: { errors },
    });
  }

  req.body.username = cleanUsername;
  req.body.fullName = cleanFullName;
  req.body.email = cleanEmail;
  req.body.roleId = parsedRoleId;
  next();
};

const updateUserValidator = (req, res, next) => {
  const { id } = req.params;
  const body = req.body || {};
  const errors = [];

  const parsedId = parseInt(id, 10);
  if (!id || Number.isNaN(parsedId) || parsedId <= 0) {
    errors.push("ID user tidak valid");
  }

  const isSelf = Boolean(req.user && Number(req.user.id) === parsedId);
  const keys = Object.keys(body);
  const isAvatarOnlyUpdate =
    keys.length > 0 && keys.every((k) => k === "avatar" || k === "photoUrl");

  // Izinkan pembaruan foto profil saja tanpa mengirim ulang seluruh field
  if (isAvatarOnlyUpdate) {
    if (
      body.avatar !== undefined &&
      body.avatar !== null &&
      typeof body.avatar !== "string"
    ) {
      errors.push("Format avatar tidak valid");
    }
    if (
      body.photoUrl !== undefined &&
      body.photoUrl !== null &&
      typeof body.photoUrl !== "string"
    ) {
      errors.push("Format photoUrl tidak valid");
    }

    if (errors.length > 0) {
      return res.status(400).json({
        status: "error",
        message: "Validasi gagal",
        data: { errors },
      });
    }

    return next();
  }

  const { username, fullName, name, email, password, roleId } = body;
  const rawFullName = fullName !== undefined ? fullName : name;

  const cleanUsername = validateUsername(username, errors);
  const cleanFullName =
    typeof rawFullName === "string" ? rawFullName.trim() : "";
  const cleanEmail = typeof email === "string" ? email.trim() : "";

  if (!cleanFullName) {
    errors.push("Nama lengkap harus diisi");
  } else if (cleanFullName.length < 2) {
    errors.push("Nama lengkap minimal 2 karakter");
  }

  if (!cleanEmail) {
    errors.push("Email harus diisi");
  } else if (!EMAIL_REGEX.test(cleanEmail)) {
    errors.push("Format email tidak valid");
  }

  const hasRoleId = roleId !== undefined && roleId !== null && roleId !== "";
  const parsedRoleId = parseInt(roleId, 10);

  if (!isSelf) {
    if (!hasRoleId) {
      errors.push("Role harus diisi");
    } else if (Number.isNaN(parsedRoleId) || parsedRoleId <= 0) {
      errors.push("Role ID harus berupa angka yang valid");
    }
  } else if (hasRoleId && (Number.isNaN(parsedRoleId) || parsedRoleId <= 0)) {
    errors.push("Role ID harus berupa angka yang valid");
  }

  if (password !== undefined && password !== null && String(password).length > 0) {
    if (String(password).length < 6) {
      errors.push("Password minimal 6 karakter");
    }
  }

  if (errors.length > 0) {
    return res.status(400).json({
      status: "error",
      message: "Validasi gagal",
      data: { errors },
    });
  }

  req.body.username = cleanUsername;
  req.body.fullName = cleanFullName;
  req.body.email = cleanEmail;
  if (hasRoleId) {
    req.body.roleId = parsedRoleId;
  }
  next();
};

const resetPasswordValidator = (req, res, next) => {
  const { id } = req.params;
  const { newPassword } = req.body || {};
  const errors = [];

  const parsedId = parseInt(id, 10);
  if (!id || Number.isNaN(parsedId) || parsedId <= 0) {
    errors.push("ID user tidak valid");
  }

  if (!newPassword) {
    errors.push("Password baru harus diisi");
  } else if (String(newPassword).length < 6) {
    errors.push("Password baru minimal 6 karakter");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      status: "error",
      message: "Validasi gagal",
      data: { errors },
    });
  }

  next();
};

const getUserByIdValidator = (req, res, next) => {
  const { id } = req.params;
  const errors = [];

  const parsedId = parseInt(id, 10);
  if (!id || Number.isNaN(parsedId) || parsedId <= 0) {
    errors.push("ID user tidak valid");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      status: "error",
      message: "Validasi gagal",
      data: { errors },
    });
  }

  next();
};

const deleteUserValidator = (req, res, next) => {
  const { id } = req.params;
  const errors = [];

  const parsedId = parseInt(id, 10);
  if (!id || Number.isNaN(parsedId) || parsedId <= 0) {
    errors.push("ID user tidak valid");
  }

  if (req.user && Number(req.user.id) === parsedId) {
    errors.push("Tidak bisa menghapus user sendiri");
  }

  if (errors.length > 0) {
    return res.status(400).json({
      status: "error",
      message: "Validasi gagal",
      data: { errors },
    });
  }

  next();
};

module.exports = {
  createUserValidator,
  updateUserValidator,
  resetPasswordValidator,
  getUserByIdValidator,
  deleteUserValidator,
};