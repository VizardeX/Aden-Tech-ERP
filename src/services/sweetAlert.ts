import Swal from 'sweetalert2'
import 'sweetalert2/dist/sweetalert2.css'
import '../styles/sweetalert.css'

const themeOptions = {
  buttonsStyling: false,
  customClass: {
    popup: 'app-swal-popup',
    title: 'app-swal-title',
    htmlContainer: 'app-swal-content',
    confirmButton: 'app-swal-confirm-button',
    icon: 'app-swal-icon',
  },
}

export function showError(message: string) {
  void Swal.fire({
    ...themeOptions,
    icon: 'error',
    iconColor: '#b42318',
    title: 'خطأ',
    text: message,
    confirmButtonText: 'حسناً',
  })
}

export function showSuccess(message: string) {
  void Swal.fire({
    ...themeOptions,
    icon: 'success',
    iconColor: '#2cafb9',
    title: 'نجاح',
    text: message,
    confirmButtonText: 'حسناً',
  })
}
