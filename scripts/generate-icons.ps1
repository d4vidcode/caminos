Add-Type -AssemblyName System.Drawing

$publicDir = Join-Path (Get-Location) "public\icons"
New-Item -ItemType Directory -Force -Path $publicDir | Out-Null

function New-RouteBitmap([int]$size, [double]$contentScale) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::FromArgb(255, 9, 9, 11))

  $cx = $size / 2.0
  $cy = $size / 2.0
  $g.TranslateTransform($cx, $cy)
  $g.ScaleTransform($contentScale, $contentScale)
  $g.TranslateTransform(-$cx, -$cy)

  $unit = $size / 512.0

  # Tarjeta interior sutil
  $cardPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $r = [float](112 * $unit)
  $rect = New-Object System.Drawing.RectangleF(($size*0.02), ($size*0.02), ($size*0.96), ($size*0.96))
  $d = $r * 2
  $cardPath.AddArc($rect.X, $rect.Y, $d, $d, 180, 90)
  $cardPath.AddArc($rect.Right - $d, $rect.Y, $d, $d, 270, 90)
  $cardPath.AddArc($rect.Right - $d, $rect.Bottom - $d, $d, $d, 0, 90)
  $cardPath.AddArc($rect.X, $rect.Bottom - $d, $d, $d, 90, 90)
  $cardPath.CloseFigure()
  $cardBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 16, 16, 20))
  $g.FillPath($cardBrush, $cardPath)
  $cardPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 38, 38, 46), [float](3 * $unit))
  $g.DrawPath($cardPen, $cardPath)

  # Ruta neón
  $routePen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 62, 207, 142), [float](36 * $unit))
  $routePen.StartCap = [System.Drawing.Drawing2D.LineCap]::Round
  $routePen.EndCap = [System.Drawing.Drawing2D.LineCap]::Round
  $routePen.LineJoin = [System.Drawing.Drawing2D.LineJoin]::Round

  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $path.AddBezier(
    [float](118 * $unit), [float](394 * $unit),
    [float](230 * $unit), [float](398 * $unit),
    [float](176 * $unit), [float](278 * $unit),
    [float](286 * $unit), [float](246 * $unit)
  )
  $path.AddBezier(
    [float](286 * $unit), [float](246 * $unit),
    [float](382 * $unit), [float](218 * $unit),
    [float](330 * $unit), [float](152 * $unit),
    [float](398 * $unit), [float](112 * $unit)
  )
  $g.DrawPath($routePen, $path)

  # Nodo de origen
  $originBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 250, 250, 250))
  $originPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 9, 9, 11), [float](10 * $unit))
  $g.FillEllipse($originBrush, [float](80 * $unit), [float](356 * $unit), [float](76 * $unit), [float](76 * $unit))
  $g.DrawEllipse($originPen, [float](80 * $unit), [float](356 * $unit), [float](76 * $unit), [float](76 * $unit))

  # Punta de destino
  $arrowBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 62, 207, 142))
  $arrowPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(255, 9, 9, 11), [float](6 * $unit))
  $state = $g.Save()
  $g.TranslateTransform([float](398 * $unit), [float](112 * $unit))
  $g.RotateTransform(-34)
  $points = @(
    (New-Object System.Drawing.PointF([float](42 * $unit), 0)),
    (New-Object System.Drawing.PointF([float](-34 * $unit), [float](32 * $unit))),
    (New-Object System.Drawing.PointF([float](-34 * $unit), [float](-32 * $unit)))
  )
  $g.FillPolygon($arrowBrush, $points)
  $g.DrawPolygon($arrowPen, $points)
  $g.Restore($state)

  $g.Dispose()
  return $bmp
}

$bmp512 = New-RouteBitmap 512 1.0
$bmp512.Save((Join-Path $publicDir "icon-512.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$bmp512.Dispose()

$bmpMaskable = New-RouteBitmap 512 0.78
$bmpMaskable.Save((Join-Path $publicDir "icon-maskable-512.png"), [System.Drawing.Imaging.ImageFormat]::Png)
$bmpMaskable.Dispose()

$source = New-RouteBitmap 512 1.0
foreach ($target in @(@(192, "icon-192.png"), @(180, "apple-touch-icon.png"))) {
  $size = [int]$target[0]
  $name = $target[1]
  $resized = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $rg = [System.Drawing.Graphics]::FromImage($resized)
  $rg.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $rg.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $rg.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $rg.DrawImage($source, 0, 0, $size, $size)
  $rg.Dispose()
  $resized.Save((Join-Path $publicDir $name), [System.Drawing.Imaging.ImageFormat]::Png)
  $resized.Dispose()
}
$source.Dispose()

Get-ChildItem $publicDir | Select-Object Name, Length
