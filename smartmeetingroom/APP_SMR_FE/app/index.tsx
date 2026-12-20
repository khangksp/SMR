import React, { useEffect, useRef, useState } from 'react';
import { 
  StyleSheet, 
  View, 
  Text, 
  TouchableOpacity, 
  StatusBar, 
  ActivityIndicator, 
  Alert,
  Modal, 
  Image,
  Platform 
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import type { User } from '@/types';
import { useRouter } from 'expo-router';
import { WebView } from 'react-native-webview';
import { isLoggedIn, loginWithGoogleBackend } from '@/utils/auth';
import { rf } from '@/utils/responsive';
import { triggerHaptic } from '@/utils/haptics';

export default function LoginScreen() {
  const router = useRouter();
  const [isLoading, setIsLoading] = useState(false);
  const [loadingMsg, setLoadingMsg] = useState('Đang kết nối...');
  const [showWebView, setShowWebView] = useState(false);
  const [authUrl, setAuthUrl] = useState('');
  const isProcessingToken = useRef(false); // Guard chống xử lý token lặp từ WebView

  // Còn phiên đăng nhập thì vào thẳng trang chủ, không bắt đăng nhập lại mỗi lần mở app.
  const [checkingSession, setCheckingSession] = useState(true);
  useEffect(() => {
    let active = true;
    isLoggedIn()
      .catch(() => false)
      .then((loggedIn) => {
        if (!active) return;
        if (loggedIn) router.replace('/home');
        else setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [router]);


  // User-Agent giả lập trình duyệt hệ thống di động tiêu chuẩn để Google không chặn WebView
  const customUserAgent = Platform.select({
    ios: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    android: 'Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/116.0.0.0 Mobile Safari/537.36',
    default: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });

  const handleGoogleLogin = async () => {
    triggerHaptic('medium');

    // Kiểm tra native module có sẵn không (true trên Development Build, false trên Expo Go)
    const { isGoogleSignInAvailable } = require('./_layout');

    if (isGoogleSignInAvailable) {
      // ===== ĐƯỜNG ĐI 1: Native SDK (Development Build) =====
      console.log('====================================================');
      console.log('🚀 [Google Auth] Bắt đầu đăng nhập Native Google Sign-In...');
      const { GoogleSignin, isErrorWithCode, statusCodes } = require('@/utils/googleSignIn');

      try {
        console.log('🔍 [Google Auth] Kiểm tra Google Play Services...');
        await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        
        // Đăng xuất phiên cũ (nếu có) để Google luôn hiện danh sách chọn tài khoản mới
        await GoogleSignin.signOut().catch(() => {});

        console.log('📲 [Google Auth] Mở hộp thoại chọn tài khoản Google (One-Tap)...');
        
        const response = await GoogleSignin.signIn();
        console.log('✅ [Google Auth] Phản hồi từ Google:', JSON.stringify({
          type: response.type,
          userEmail: response.data?.user?.email,
          userName: response.data?.user?.name,
          hasIdToken: !!response.data?.idToken,
        }, null, 2));

        // v16: signIn() trả {type: 'cancelled', data: null} khi người dùng đóng hộp thoại — không phải lỗi
        if (response.type === 'cancelled') {
          console.log('ℹ️ [Google Auth] Người dùng đã đóng hộp thoại chọn tài khoản.');
          return;
        }

        const idToken = response.data?.idToken;

        if (idToken) {
          await handleGoogleLoginSuccess(idToken);
        } else {
          console.error('❌ [Google Auth] Không tìm thấy idToken trong phản hồi của Google!');
          triggerHaptic('error');
          Alert.alert('Lỗi đăng nhập', 'Không nhận được token xác thực từ Google. Vui lòng thử lại.');
        }
      } catch (error: any) {
        console.error('❌ [Google Auth] Đăng nhập Google thất bại!');
        console.error('📋 Chi tiết lỗi:', error);
        
        if (isErrorWithCode(error)) {
          console.error('🏷️ Mã lỗi (error.code):', error.code);
          switch (error.code) {
            case statusCodes.SIGN_IN_CANCELLED:
              console.log('ℹ️ [Google Auth] Người dùng đã đóng/hủy hộp thoại chọn tài khoản.');
              break;
            case statusCodes.IN_PROGRESS:
              console.warn('⚠️ [Google Auth] Đang có một tiến trình đăng nhập khác đang chạy...');
              break;
            case statusCodes.PLAY_SERVICES_NOT_AVAILABLE:
              console.error('❌ [Google Auth] Google Play Services không khả dụng trên thiết bị này.');
              triggerHaptic('error');
              Alert.alert('Lỗi', 'Google Play Services không khả dụng hoặc cần cập nhật trên thiết bị này.');
              break;
            default:
              if (error.message && error.message.includes('DEVELOPER_ERROR')) {
                console.error('----------------------------------------------------');
                console.error('🚨 [HƯỚNG DẪN FIX DEVELOPER_ERROR]:');
                console.error('1. Vào Google Cloud Console: https://console.cloud.google.com/apis/credentials');
                console.error('2. Tạo OAuth Client ID loại Android với:');
                console.error('   - Package name: com.smr.app');
                console.error('   - SHA-1: 5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25');
                console.error('----------------------------------------------------');
              }
              triggerHaptic('error');
              Alert.alert('Lỗi đăng nhập', `Không thể đăng nhập Google: ${error.message}`);
          }
        } else {
          triggerHaptic('error');
          Alert.alert('Lỗi đăng nhập', error.message || 'Đã xảy ra lỗi không xác định.');
        }
      }
    } else {
      // ===== ĐƯỜNG ĐI 2: WebView Fallback (Expo Go) =====
      console.log('🌐 [Google Auth] Chạy trên Expo Go -> Dùng WebView Fallback');

      const redirectUri = 'https://auth.expo.io/@anonymous/smr-fe2';
      const url = `https://accounts.google.com/o/oauth2/v2/auth?` +
        `client_id=723842719869-u1d5cvn81b72lbm3jqtp6kq77v20h0hs.apps.googleusercontent.com` +
        `&redirect_uri=${encodeURIComponent(redirectUri)}` +
        `&response_type=id_token` +
        `&scope=${encodeURIComponent('openid profile email')}` +
        `&nonce=smr_nonce_random`;

      setAuthUrl(url);
      setShowWebView(true);
    }
  };

  const handleGoogleLoginSuccess = async (idToken: string) => {
    setIsLoading(true);
    setLoadingMsg('Đang xác thực với máy chủ SMR...');
    console.log('====================================================');
    console.log('🔑 [GOOGLE ID TOKEN]:');
    console.log(idToken);
    console.log('====================================================');
    console.log('🔄 [Backend Auth] Đang gửi idToken lên máy chủ SMR để xác thực...');
    
    try {
      const user = await loginWithGoogleBackend(idToken);
      triggerHaptic('success');
      console.log('🎉 [Backend Auth] Đăng nhập backend SMR thành công!');
      console.log('👤 Thông tin User:', JSON.stringify(user, null, 2));
      console.log('====================================================');
      router.replace('/home');
    } catch (error: any) {
      console.error('❌ [Backend Auth] Xác thực với backend SMR thất bại:', error.message);
      console.log('====================================================');
      
      // Xóa phiên Google vừa chọn nếu bị Backend từ chối để lần sau chọn lại email khác
      try {
        const { GoogleSignin } = require('@/utils/googleSignIn');
        await GoogleSignin.signOut().catch(() => {});
      } catch (e) {}

      triggerHaptic('error');
      Alert.alert(
        'Lỗi xác thực', 
        error.message || 'Không thể xác thực tài khoản Google với máy chủ SMR.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Theo dõi sự thay đổi URL của WebView để bắt Token (chỉ dùng cho WebView fallback)
  const handleNavigationStateChange = (navState: any) => {
    const url = navState.url;
    console.log('[WebView Nav] URL đang tải:', url);

    // Kiểm tra xem trang có redirect về link proxy có chứa id_token của Google không
    if (url.includes('id_token=')) {
      // Guard: chỉ xử lý token 1 lần (WebView có thể fire event nhiều lần cho cùng URL)
      if (isProcessingToken.current) return;
      isProcessingToken.current = true;

      setShowWebView(false);
      
      // Parse id_token từ URL
      const params: any = {};
      const hashSplit = url.split('#');
      const querySplit = url.split('?');
      const searchStr = hashSplit[1] || querySplit[1];

      if (searchStr) {
        searchStr.split('&').forEach((param: string) => {
          const parts = param.split('=');
          if (parts.length === 2) {
            params[parts[0]] = decodeURIComponent(parts[1]);
          }
        });
      }

      const idToken = params.id_token;
      if (idToken) {
        handleGoogleLoginSuccess(idToken).finally(() => {
          isProcessingToken.current = false;
        });
      } else {
        isProcessingToken.current = false;
      }
    } else if (url.includes('error=')) {
      setShowWebView(false);
      triggerHaptic('error');
      Alert.alert('Lỗi đăng nhập', 'Xác thực Google bị từ chối.');
    }
  };

  if (checkingSession) return <View style={{ flex: 1, backgroundColor: '#FFFFFF' }} />;

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
      
      {/* Phần giới thiệu */}
      <View style={styles.brandContainer}>
        <Image source={require('@/assets/images/icon.png')} style={styles.logoImage} />
        <Text style={styles.brandText}>PHÒNG HỌP THÔNG MINH</Text>
        <Text style={styles.subBrandText}>Trường Đại học Bình Dương</Text>
      </View>

      {/* Nút đăng nhập */}
      <View style={styles.buttonContainer}>
        {isLoading ? (
          <View style={styles.loadingWrapper}>
            <ActivityIndicator size="small" color="#1E293B" />
            <Text style={styles.loadingText}>{loadingMsg}</Text>
          </View>
        ) : (
          <View style={styles.buttonsWrapper}>
            <TouchableOpacity 
              activeOpacity={0.8}
              style={styles.btnLogin}
              onPress={handleGoogleLogin}
            >
              <Image source={require('@/assets/images/google-g.png')} style={styles.googleIcon} />
              <Text style={styles.btnLoginText}>Đăng nhập bằng Google</Text>
            </TouchableOpacity>

          </View>
        )}
      </View>

      {/* Footer nhỏ */}
      <View style={styles.footer}>
        <Text style={styles.footerText}>Phát triển bởi SMR Team</Text>
      </View>

      {/* Modal hiển thị Pop-up WebView Đăng nhập Google nhúng (Fallback cho Expo Go) */}
      <Modal
        visible={showWebView}
        animationType="slide"
        onRequestClose={() => setShowWebView(false)}
      >
        <SafeAreaView style={styles.modalContainer}>
          {/* Header của Modal */}
          <View style={styles.modalHeader}>
            <TouchableOpacity 
              style={styles.btnClose} 
              onPress={() => setShowWebView(false)}
            >
              <Ionicons name="close" size={24} color="#0F172A" />
            </TouchableOpacity>
            <Text style={styles.modalTitle}>Đăng nhập Google</Text>
            <View style={styles.headerPlaceholder} />
          </View>

          {/* Khung hiển thị WebView */}
          <View style={styles.webviewWrapper}>
            <WebView
              source={{ uri: authUrl }}
              userAgent={customUserAgent}
              onNavigationStateChange={handleNavigationStateChange}
              style={styles.webview}
              incognito={false} 
              startInLoadingState={true}
              renderLoading={() => (
                <View style={styles.webviewLoader}>
                  <ActivityIndicator size="large" color="#1E293B" />
                  <Text style={styles.loaderText}>Đang tải form đăng nhập Google...</Text>
                </View>
              )}
            />
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },
  brandContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 80,
  },
  logoImage: {
    width: 96,
    height: 96,
    borderRadius: 24,
    marginBottom: 20,
    shadowColor: '#AD171C',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 6,
  },
  brandText: {
    fontSize: rf(22),
    fontWeight: '900',
    color: '#AD171C',
    letterSpacing: 1.5,
  },
  subBrandText: {
    fontSize: rf(13),
    color: '#64748B',
    marginTop: 4,
    fontWeight: '500',
  },
  buttonContainer: {
    marginBottom: 80,
  },
  buttonsWrapper: {
    gap: 12,
  },
  btnLogin: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    height: 50,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  googleIcon: {
    width: 20,
    height: 20,
    marginRight: 12,
  },
  btnLoginText: {
    fontSize: rf(15),
    fontWeight: 'bold',
    color: '#1E293B',
  },
  btnBypassText: {
    fontSize: rf(11),
    color: '#94A3B8',
    fontWeight: 'bold',
    letterSpacing: 0.5,
  },
  loadingWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 50,
    gap: 10,
  },
  loadingText: {
    fontSize: rf(14),
    color: '#64748B',
  },
  footer: {
    paddingBottom: 20,
    alignItems: 'center',
  },
  footerText: {
    fontSize: rf(10),
    color: '#94A3B8',
  },
  // Styles dành cho Modal WebView (Fallback Expo Go)
  modalContainer: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 56,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    paddingHorizontal: 16,
  },
  btnClose: {
    padding: 4,
  },
  modalTitle: {
    fontSize: rf(16),
    fontWeight: 'bold',
    color: '#0F172A',
  },
  headerPlaceholder: {
    width: 32, // Để cân bằng với nút Close ở bên trái
  },
  webviewWrapper: {
    flex: 1,
    position: 'relative',
  },
  webview: {
    flex: 1,
  },
  webviewLoader: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 999,
  },
  loaderText: {
    marginTop: 12,
    fontSize: rf(13),
    color: '#64748B',
  },
});
