; Pantallas propias del instalador de Ventra: bienvenida y final con el diseño de diseno.html
; ocupando toda la ventana (sin los textos ni las casillas de Windows).
; Lo incluye src-tauri/windows/installer.nsi (bundle.windows.nsis.template) después de las páginas.
; Las imágenes salen de diseno.html con render.cjs, en cinco tamaños: se usa la que mejor
; calza con la escala de pantalla de la PC (100 %, 125 %, 150 %, 175 % o 200 %).
;
; En las actualizaciones automáticas (modo silencioso o pasivo) estas pantallas no aparecen.

!define /ifndef STM_SETIMAGE 0x0172

; Ancho y alto del área de la página en $R1 y $R2; tamaño de imagen elegido en $R3
!macro VENTRA_MEDIR PAGE
  System::Call "*(i,i,i,i)p.R0"
  System::Call "user32::GetClientRect(p ${PAGE}, p R0)"
  System::Call "*$R0(i,i,i.R1,i.R2)"
  System::Free $R0
  ${If} $R1 > 870
    StrCpy $R3 200
  ${ElseIf} $R1 > 746
    StrCpy $R3 175
  ${ElseIf} $R1 > 622
    StrCpy $R3 150
  ${ElseIf} $R1 > 497
    StrCpy $R3 125
  ${Else}
    StrCpy $R3 100
  ${EndIf}
!macroend

; Saca la imagen del tamaño elegido a $PLUGINSDIR\${NOMBRE}.bmp
!macro VENTRA_SACAR NOMBRE
  ${If} $R3 = 200
    File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${VENTRA_INSTALADOR}\${NOMBRE}-200.bmp"
  ${ElseIf} $R3 = 175
    File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${VENTRA_INSTALADOR}\${NOMBRE}-175.bmp"
  ${ElseIf} $R3 = 150
    File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${VENTRA_INSTALADOR}\${NOMBRE}-150.bmp"
  ${ElseIf} $R3 = 125
    File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${VENTRA_INSTALADOR}\${NOMBRE}-125.bmp"
  ${Else}
    File "/oname=$PLUGINSDIR\${NOMBRE}.bmp" "${VENTRA_INSTALADOR}\${NOMBRE}-100.bmp"
  ${EndIf}
!macroend

; Estira el control de imagen a toda la página y le pone la imagen nueva.
; MUI libera BITMAPVAR al salir de la página, así que la nueva queda ahí.
!macro VENTRA_PANTALLA PAGE IMAGE BITMAPVAR NOMBRE
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  !insertmacro VENTRA_MEDIR ${PAGE}
  !insertmacro VENTRA_SACAR ${NOMBRE}
  System::Call "user32::SetWindowPos(p ${IMAGE}, p 0, i 0, i 0, i $R1, i $R2, i 0x14)"
  System::Call "user32::LoadImage(p 0, t '$PLUGINSDIR\${NOMBRE}.bmp', i 0, i $R1, i $R2, i 0x10) p.R4"
  ${If} $R4 <> 0
    SendMessage ${IMAGE} ${STM_SETIMAGE} 0 $R4
    ${If} ${BITMAPVAR} <> 0
    ${AndIf} ${BITMAPVAR} <> $R4
      System::Call "gdi32::DeleteObject(p ${BITMAPVAR})"
    ${EndIf}
    StrCpy ${BITMAPVAR} $R4
  ${EndIf}
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
!macroend

Function VentraBienvenida
  !insertmacro VENTRA_PANTALLA $mui.WelcomePage $mui.WelcomePage.Image $mui.WelcomePage.Image.Bitmap "bienvenida"
  ShowWindow $mui.WelcomePage.Title ${SW_HIDE}
  ShowWindow $mui.WelcomePage.Text ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 1
  SendMessage $0 ${WM_SETTEXT} 0 "STR:Instalar"
FunctionEnd

; Las casillas quedan marcadas y ocultas: al tocar "Abrir Ventra" se crea el acceso directo
; en el escritorio y se abre la app, como hacía la página de Windows con las dos tildadas.
Function VentraFinal
  !insertmacro VENTRA_PANTALLA $mui.FinishPage $mui.FinishPage.Image $mui.FinishPage.Image.Bitmap "final"
  ShowWindow $mui.FinishPage.Title ${SW_HIDE}
  ShowWindow $mui.FinishPage.Text ${SW_HIDE}
  ShowWindow $mui.FinishPage.Run ${SW_HIDE}
  ShowWindow $mui.FinishPage.ShowReadme ${SW_HIDE}
  ; sin "< Atrás" ni "Cancelar" (en esta página no hacen nada): "Abrir Ventra" va a la esquina
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  GetDlgItem $0 $HWNDPARENT 3
  ShowWindow $0 ${SW_HIDE}
  GetDlgItem $0 $HWNDPARENT 2
  System::Call "*(i,i,i,i)p.R0"
  System::Call "user32::GetWindowRect(p r0, p R0)"
  System::Call "user32::MapWindowPoints(p 0, p $HWNDPARENT, p R0, i 2)"
  System::Call "*$R0(i.R1,i.R2,i.R3,i.R4)"
  System::Free $R0
  ShowWindow $0 ${SW_HIDE}
  IntOp $R3 $R3 - $R1
  IntOp $R4 $R4 - $R2
  GetDlgItem $0 $HWNDPARENT 1
  System::Call "user32::SetWindowPos(p r0, p 0, i R1, i R2, i R3, i R4, i 0x14)"
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
FunctionEnd

; Pantalla de progreso: debajo de la barra, una tarjeta con Ventri y un dato de la caja.
; La página es de Windows (sin nsDialogs): la imagen se agrega como un control STATIC más.
Function VentraInstalando
  Push $R0
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R5
  Push $R6
  FindWindow $R5 "#32770" "" $HWNDPARENT
  GetDlgItem $R6 $R5 1004 ; barra de progreso
  ; rectángulo de la barra en coordenadas de la página
  System::Call "*(i,i,i,i)p.R0"
  System::Call "user32::GetWindowRect(p R6, p R0)"
  System::Call "user32::MapWindowPoints(p 0, p R5, p R0, i 2)"
  System::Call "*$R0(i.R1,i,i.R2,i.R3)"
  System::Free $R0
  IntOp $R2 $R2 - $R1  ; ancho = el de la barra
  IntOp $R3 $R3 + 18   ; arriba = debajo de la barra
  IntOp $R4 $R2 * 150
  IntOp $R4 $R4 / 452  ; alto con la proporción del diseño
  ${If} $R2 > 791
    File "/oname=$PLUGINSDIR\instalando.bmp" "${VENTRA_INSTALADOR}\instalando-200.bmp"
  ${ElseIf} $R2 > 678
    File "/oname=$PLUGINSDIR\instalando.bmp" "${VENTRA_INSTALADOR}\instalando-175.bmp"
  ${ElseIf} $R2 > 565
    File "/oname=$PLUGINSDIR\instalando.bmp" "${VENTRA_INSTALADOR}\instalando-150.bmp"
  ${ElseIf} $R2 > 452
    File "/oname=$PLUGINSDIR\instalando.bmp" "${VENTRA_INSTALADOR}\instalando-125.bmp"
  ${Else}
    File "/oname=$PLUGINSDIR\instalando.bmp" "${VENTRA_INSTALADOR}\instalando-100.bmp"
  ${EndIf}
  ; WS_CHILD | WS_VISIBLE | SS_BITMAP
  System::Call "user32::CreateWindowEx(i 0, t 'STATIC', t '', i 0x5000000E, i R1, i R3, i R2, i R4, p R5, p 0, p 0, p 0) p.R6"
  System::Call "user32::LoadImage(p 0, t '$PLUGINSDIR\instalando.bmp', i 0, i R2, i R4, i 0x10) p.R0"
  SendMessage $R6 ${STM_SETIMAGE} 0 $R0
  Pop $R6
  Pop $R5
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
  Pop $R0
FunctionEnd
