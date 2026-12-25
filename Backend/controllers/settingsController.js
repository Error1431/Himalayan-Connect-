const Settings = require('../models/Settings');
const User = require('../models/User');
const { getFileUrl, deleteStoredFile, makeUploader } = require('../middleware/upload');

// Avatars share the app-wide storage (MongoDB by default, Cloudinary if
// configured) — see middleware/upload.js. Photos only, 2 MB max.
const upload = makeUploader({ imagesOnly: true, maxSize: 2 * 1024 * 1024 }).single('avatar');
exports.uploadAvatar = upload;

exports.getSettings = async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;

        // Atomic find-or-create avoids a duplicate-key crash when two
        // requests for a brand-new user's settings race each other
        // (e.g. React StrictMode double-invoking effects in development).
        const settings = await Settings.findOneAndUpdate(
            { user: userId },
            {
                $setOnInsert: {
                    user: userId,
                    profile: {
                        displayName: req.user.name || '',
                        phone: req.user.phone || '',
                        alternateEmail: req.user.email || ''
                    }
                }
            },
            { new: true, upsert: true, setDefaultsOnInsert: true }
        );

        res.status(200).json({
            success: true,
            settings: settings
        });

    } catch (error) {
        console.error('Get Settings Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error fetching settings',
            error: error.message
        });
    }
};

exports.updateSettings = async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        let settings = await Settings.findOne({ user: userId });

        if (!settings) {
            settings = new Settings({ user: userId });
        }

        const allowedUpdates = [
            'profile', 'notifications', 'privacy', 'preferences',
            'farmer', 'homestay', 'payment', 'security'
        ];

        allowedUpdates.forEach(key => {
            if (req.body[key]) {
                const currentData = settings[key].toObject ? settings[key].toObject() : settings[key];
                settings[key] = { ...currentData, ...req.body[key] };
            }
        });

        if (req.file) {
            if (settings.profile.avatar) {
                // Remove the photo being replaced, wherever it is stored.
                try {
                    await deleteStoredFile(settings.profile.avatar);
                } catch (err) {
                    console.error('Error deleting old avatar:', err.message);
                }
            }
            settings.profile.avatar = getFileUrl(req.file, 'avatars');

            // Avatars were only ever saved on the Settings document, which
            // is what the navbar reads — but public profile pages (seen when
            // clicking a seller's name from a product/homestay listing) read
            // the User document instead, so the photo never showed up there.
            // Keep both in sync on every upload.
            await User.findByIdAndUpdate(userId, { avatar: settings.profile.avatar });
        }

        await settings.save();

        res.status(200).json({
            success: true,
            message: 'Settings updated successfully',
            settings: settings
        });

    } catch (error) {
        console.error('Update Settings Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error updating settings',
            error: error.message
        });
    }
};

exports.updateProfileSection = async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const settings = await Settings.findOne({ user: userId });

        if (!settings) {
            return res.status(404).json({
                success: false,
                message: 'Settings not found'
            });
        }

        const currentProfile = settings.profile.toObject ? settings.profile.toObject() : settings.profile;
        settings.profile = { ...currentProfile, ...req.body };
        await settings.save();

        res.status(200).json({
            success: true,
            message: 'Profile updated successfully',
            settings: settings
        });

    } catch (error) {
        console.error('Update Profile Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error updating profile',
            error: error.message
        });
    }
};

exports.updateNotifications = async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const settings = await Settings.findOne({ user: userId });

        if (!settings) {
            return res.status(404).json({
                success: false,
                message: 'Settings not found'
            });
        }

        const currentNotifications = settings.notifications.toObject ? settings.notifications.toObject() : settings.notifications;
        settings.notifications = { ...currentNotifications, ...req.body };
        await settings.save();

        res.status(200).json({
            success: true,
            message: 'Notification preferences updated',
            settings: settings
        });

    } catch (error) {
        console.error('Update Notifications Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error updating notifications',
            error: error.message
        });
    }
};

exports.updatePrivacy = async (req, res) => {
    try {
        const userId = req.user.id || req.user._id;
        const settings = await Settings.findOne({ user: userId });

        if (!settings) {
            return res.status(404).json({
                success: false,
                message: 'Settings not found'
            });
        }

        const currentPrivacy = settings.privacy.toObject ? settings.privacy.toObject() : settings.privacy;
        settings.privacy = { ...currentPrivacy, ...req.body };
        await settings.save();

        res.status(200).json({
            success: true,
            message: 'Privacy settings updated',
            settings: settings
        });

    } catch (error) {
        console.error('Update Privacy Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error updating privacy settings',
            error: error.message
        });
    }
};

exports.changePassword = async (req, res) => {
    try {
        const { currentPassword, newPassword } = req.body;

        if (!currentPassword || !newPassword) {
            return res.status(400).json({
                success: false,
                message: 'Current and new password are required'
            });
        }

        if (newPassword.length < 6) {
            return res.status(400).json({
                success: false,
                message: 'New password must be at least 6 characters'
            });
        }

        const userId = req.user.id || req.user._id;
        const user = await User.findById(userId).select('+password');

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        const isMatch = await user.comparePassword(currentPassword);
        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: 'Current password is incorrect'
            });
        }

        user.password = newPassword;
        await user.save();

        const settings = await Settings.findOne({ user: userId });
        if (settings) {
            settings.security.lastPasswordChange = new Date();
            await settings.save();
        }

        res.status(200).json({
            success: true,
            message: 'Password changed successfully'
        });

    } catch (error) {
        console.error('Change Password Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error changing password',
            error: error.message
        });
    }
};

exports.deleteAccount = async (req, res) => {
    try {
        const { password, confirmation } = req.body;

        if (confirmation !== 'DELETE MY ACCOUNT') {
            return res.status(400).json({
                success: false,
                message: 'Invalid confirmation text'
            });
        }

        const userId = req.user.id || req.user._id;
        const user = await User.findById(userId).select('+password');

        if (!user) {
            return res.status(404).json({
                success: false,
                message: 'User not found'
            });
        }

        const isMatch = await user.comparePassword(password);
        if (!isMatch) {
            return res.status(400).json({
                success: false,
                message: 'Incorrect password'
            });
        }

        await Settings.findOneAndDelete({ user: userId });
        await User.findByIdAndDelete(userId);

        res.status(200).json({
            success: true,
            message: 'Account deleted successfully'
        });

    } catch (error) {
        console.error('Delete Account Error:', error);
        res.status(500).json({
            success: false,
            message: 'Error deleting account',
            error: error.message
        });
    }
};