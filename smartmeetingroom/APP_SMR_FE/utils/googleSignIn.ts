/**
 * Module wrapper cho Google Sign-In native SDK.
 * File này CHỈ được require khi đã xác nhận native module RNGoogleSignin tồn tại
 * (tức là đang chạy trên Development Build, KHÔNG phải Expo Go).
 * 
 * KHÔNG import file này ở top-level của bất kỳ file nào.
 * Luôn kiểm tra isGoogleSignInAvailable trước khi require.
 */
import { GoogleSignin, isErrorWithCode, statusCodes } from '@react-native-google-signin/google-signin';

export { GoogleSignin, isErrorWithCode, statusCodes };
