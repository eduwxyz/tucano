package main

import (
	"errors"
	"runtime"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// UI Automation through hand-written vtables (no cgo). Indexes count from IUnknown (0
// QueryInterface, 1 AddRef, 2 Release) in the order UIAutomationClient.h declares the methods.
//
// Every call passes its pointers inline in syscall.SyscallN's argument list (which keeps them
// alive and in place), so out-parameters on the Go stack are safe.

// IUIAutomation
const (
	iuiaElementFromHandle       = 6
	iuiaElementFromPoint        = 7
	iuiaGetFocusedElement       = 8
	iuiaGetControlViewWalker    = 14
	iuiaGetRawViewWalker        = 16
	iuiaCreateCacheRequest      = 20
	iuiaCreatePropertyCondition = 23
)

// IUIAutomationElement
const (
	elFindFirstIdx                 = 5
	elGetCurrentPropertyValue      = 10
	elGetCachedPropertyValue       = 12
	elGetCurrentProcessId          = 20
	elGetCurrentControlType        = 21
	elGetCurrentName               = 23
	elGetCurrentAutomationId       = 29
	elGetCurrentIsPassword         = 35
	elGetCurrentNativeWindowHandle = 36
	elGetCurrentIsOffscreen        = 38
	elGetCurrentBoundingRectangle  = 43
	elGetCachedControlType         = 53
	elGetCachedName                = 55
	elGetCachedIsPassword          = 67
	elGetCachedIsOffscreen         = 70
)

// IUIAutomationTreeWalker
const (
	twGetParentElement                = 3
	twGetFirstChildElement            = 4
	twGetNextSiblingElement           = 6
	twGetFirstChildElementBuildCache  = 10
	twGetNextSiblingElementBuildCache = 12
)

// IUIAutomationCacheRequest
const crAddProperty = 3

const (
	treeScopeDescendants = 0x4

	uiaBoundingRectanglePropertyId  = 30001
	uiaProcessIdPropertyId          = 30002
	uiaControlTypePropertyId        = 30003
	uiaNamePropertyId               = 30005
	uiaAutomationIdPropertyId       = 30011
	uiaIsPasswordPropertyId         = 30019
	uiaNativeWindowHandlePropertyId = 30020
	uiaIsOffscreenPropertyId        = 30022
	uiaValueValuePropertyId         = 30045

	vtEmpty = 0
	vtI4    = 3
	vtBSTR  = 8
	vtBool  = 11
)

var (
	clsidCUIAutomation = windows.GUID{Data1: 0xff48dba4, Data2: 0x60ef, Data3: 0x4201, Data4: [8]byte{0xaa, 0x87, 0x54, 0x10, 0x3e, 0xef, 0x59, 0x4e}}
	iidIUIAutomation   = windows.GUID{Data1: 0x30cbe57d, Data2: 0xd9d0, Data3: 0x452a, Data4: [8]byte{0xab, 0x13, 0x7a, 0xc5, 0xac, 0x48, 0x25, 0xee}}
)

// com is any COM interface pointer: its first word points at the vtable.
type com struct{ vtbl *[128]uintptr }

func hr(r uintptr) error {
	if int32(r) < 0 {
		return windows.Errno(r)
	}
	return nil
}

func (c *com) release() {
	if c != nil {
		syscall.SyscallN(c.vtbl[2], uintptr(unsafe.Pointer(c)))
	}
}

func (c *com) callV(i int, a uintptr) error {
	r, _, _ := syscall.SyscallN(c.vtbl[i], uintptr(unsafe.Pointer(c)), a)
	return hr(r)
}

func (c *com) callP(i int, p unsafe.Pointer) error {
	r, _, _ := syscall.SyscallN(c.vtbl[i], uintptr(unsafe.Pointer(c)), uintptr(p))
	return hr(r)
}

func (c *com) callVP(i int, a uintptr, p unsafe.Pointer) error {
	r, _, _ := syscall.SyscallN(c.vtbl[i], uintptr(unsafe.Pointer(c)), a, uintptr(p))
	return hr(r)
}

func (c *com) callVVP(i int, a, b uintptr, p unsafe.Pointer) error {
	r, _, _ := syscall.SyscallN(c.vtbl[i], uintptr(unsafe.Pointer(c)), a, b, uintptr(p))
	return hr(r)
}

func (c *com) callPP(i int, p, q unsafe.Pointer) error {
	r, _, _ := syscall.SyscallN(c.vtbl[i], uintptr(unsafe.Pointer(c)), uintptr(p), uintptr(q))
	return hr(r)
}

func (c *com) callPPP(i int, p, q, s unsafe.Pointer) error {
	r, _, _ := syscall.SyscallN(c.vtbl[i], uintptr(unsafe.Pointer(c)), uintptr(p), uintptr(q), uintptr(s))
	return hr(r)
}

func (c *com) callVPP(i int, a uintptr, p, q unsafe.Pointer) error {
	r, _, _ := syscall.SyscallN(c.vtbl[i], uintptr(unsafe.Pointer(c)), a, uintptr(p), uintptr(q))
	return hr(r)
}

// variant is a VARIANT: 24 bytes on 64-bit (the union is 16), 16 on 32-bit.
type variant struct {
	VT   uint16
	_    [3]uint16
	Data [2]uintptr
}

func (v *variant) clear() { procVariantClear.Call(uintptr(unsafe.Pointer(v))) }

func (v *variant) i4() int32 { return *(*int32)(unsafe.Pointer(&v.Data[0])) }

func (v *variant) str() string {
	if v.VT != vtBSTR {
		return ""
	}
	return bstrString(*(**uint16)(unsafe.Pointer(&v.Data[0])))
}

func bstrString(b *uint16) string {
	if b == nil {
		return ""
	}
	n, _, _ := procSysStringLen.Call(uintptr(unsafe.Pointer(b)))
	if n == 0 {
		return ""
	}
	return windows.UTF16ToString(unsafe.Slice(b, n))
}

// takeBSTR converts and frees a BSTR the callee allocated.
func takeBSTR(b *uint16) string {
	if b == nil {
		return ""
	}
	s := bstrString(b)
	procSysFreeString.Call(uintptr(unsafe.Pointer(b)))
	return s
}

// ---- the automation object ----

// uia keeps one IUIAutomation alive on a thread that stays in the multithreaded apartment forever,
// so the MTA (and the object) outlive every call. Calls run on any goroutine: withCOM joins the MTA
// for their duration.
type uia struct {
	once sync.Once
	auto *com
	err  error
}

func (u *uia) get() (*com, error) {
	u.once.Do(func() {
		ready := make(chan struct{})
		go func() {
			runtime.LockOSThread() // never unlocked: this thread holds the MTA open
			if !coInit() {
				u.err = errors.New("COM could not start")
				close(ready)
				return
			}
			var a *com
			r, _, _ := procCoCreateInstance.Call(
				uintptr(unsafe.Pointer(&clsidCUIAutomation)), 0, clsctxInprocServer|clsctxLocalServer,
				uintptr(unsafe.Pointer(&iidIUIAutomation)), uintptr(unsafe.Pointer(&a)))
			if err := hr(r); err != nil || a == nil {
				u.err = errors.New("UI Automation is not available")
			} else {
				u.auto = a
			}
			close(ready)
			select {} // keep the thread
		}()
		<-ready
	})
	return u.auto, u.err
}

// withCOM runs f on a locked thread inside the MTA.
func withCOM(f func()) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if coInit() {
		defer windows.CoUninitialize()
	}
	f()
}

// coInit joins the MTA; true when CoUninitialize must balance it (S_OK or S_FALSE).
func coInit() bool {
	err := windows.CoInitializeEx(0, windows.COINIT_MULTITHREADED)
	return err == nil || err == syscall.Errno(1)
}

// ---- IUIAutomation ----

func elementFromPoint(a *com, p Point) *com {
	var el *com
	var err error
	if unsafe.Sizeof(uintptr(0)) == 8 {
		err = a.callVP(iuiaElementFromPoint, pointArg(p)[0], unsafe.Pointer(&el))
	} else {
		pa := pointArg(p)
		err = a.callVVP(iuiaElementFromPoint, pa[0], pa[1], unsafe.Pointer(&el))
	}
	if err != nil {
		return nil
	}
	return el
}

func elementFromHandle(a *com, h windows.HWND) *com {
	var el *com
	if a.callVP(iuiaElementFromHandle, uintptr(h), unsafe.Pointer(&el)) != nil {
		return nil
	}
	return el
}

func focusedElement(a *com) *com {
	var el *com
	if a.callP(iuiaGetFocusedElement, unsafe.Pointer(&el)) != nil {
		return nil
	}
	return el
}

func controlViewWalker(a *com) *com {
	var w *com
	if a.callP(iuiaGetControlViewWalker, unsafe.Pointer(&w)) != nil {
		return nil
	}
	return w
}

func rawViewWalker(a *com) *com {
	var w *com
	if a.callP(iuiaGetRawViewWalker, unsafe.Pointer(&w)) != nil {
		return nil
	}
	return w
}

func createCacheRequest(a *com, props ...int) *com {
	var cr *com
	if a.callP(iuiaCreateCacheRequest, unsafe.Pointer(&cr)) != nil || cr == nil {
		return nil
	}
	for _, id := range props {
		cr.callV(crAddProperty, uintptr(id))
	}
	return cr
}

// controlTypeCondition: ControlType == ct. A VARIANT is passed by value; on x64 and arm64 a struct
// that big goes by reference to a caller-owned copy, which is what passing its address does.
func controlTypeCondition(a *com, ct int) *com {
	if unsafe.Sizeof(uintptr(0)) != 8 {
		return nil
	}
	v := variant{VT: vtI4}
	*(*int32)(unsafe.Pointer(&v.Data[0])) = int32(ct)
	var cond *com
	if a.callVPP(iuiaCreatePropertyCondition, uiaControlTypePropertyId, unsafe.Pointer(&v), unsafe.Pointer(&cond)) != nil {
		return nil
	}
	return cond
}

// ---- IUIAutomationElement ----

func elName(el *com) string {
	var b *uint16
	if el.callP(elGetCurrentName, unsafe.Pointer(&b)) != nil {
		return ""
	}
	return takeBSTR(b)
}

func elAutomationID(el *com) string {
	var b *uint16
	if el.callP(elGetCurrentAutomationId, unsafe.Pointer(&b)) != nil {
		return ""
	}
	return takeBSTR(b)
}

func elControlType(el *com) int {
	var v int32
	if el.callP(elGetCurrentControlType, unsafe.Pointer(&v)) != nil {
		return 0
	}
	return int(v)
}

func elPid(el *com) int {
	var v int32
	if el.callP(elGetCurrentProcessId, unsafe.Pointer(&v)) != nil {
		return 0
	}
	return int(v)
}

func elHandle(el *com) windows.HWND {
	var h uintptr
	if el.callP(elGetCurrentNativeWindowHandle, unsafe.Pointer(&h)) != nil {
		return 0
	}
	return windows.HWND(h)
}

func elRect(el *com) rect32 {
	var r rect32
	if el.callP(elGetCurrentBoundingRectangle, unsafe.Pointer(&r)) != nil {
		return rect32{}
	}
	return r
}

func elIsPassword(el *com) bool {
	var v int32
	if el.callP(elGetCurrentIsPassword, unsafe.Pointer(&v)) != nil {
		return false
	}
	return v != 0
}

func elIsOffscreen(el *com) bool {
	var v int32
	if el.callP(elGetCurrentIsOffscreen, unsafe.Pointer(&v)) != nil {
		return false
	}
	return v != 0
}

// elValue: the Value pattern's value (through its property, so no pattern object to release).
func elValue(el *com) string {
	var v variant
	if el.callVP(elGetCurrentPropertyValue, uiaValueValuePropertyId, unsafe.Pointer(&v)) != nil {
		return ""
	}
	defer v.clear()
	return v.str()
}

func elFindFirst(el *com, cond *com) *com {
	if cond == nil {
		return nil
	}
	var found *com
	if el.callVPP(elFindFirstIdx, treeScopeDescendants, unsafe.Pointer(cond), unsafe.Pointer(&found)) != nil {
		return nil
	}
	return found
}

func elCachedName(el *com) string {
	var b *uint16
	if el.callP(elGetCachedName, unsafe.Pointer(&b)) != nil {
		return ""
	}
	return takeBSTR(b)
}

func elCachedControlType(el *com) int {
	var v int32
	if el.callP(elGetCachedControlType, unsafe.Pointer(&v)) != nil {
		return 0
	}
	return int(v)
}

func elCachedBool(el *com, idx int) bool {
	var v int32
	if el.callP(idx, unsafe.Pointer(&v)) != nil {
		return false
	}
	return v != 0
}

func elCachedValue(el *com) string {
	var v variant
	if el.callVP(elGetCachedPropertyValue, uiaValueValuePropertyId, unsafe.Pointer(&v)) != nil {
		return ""
	}
	defer v.clear()
	return v.str()
}

// ---- IUIAutomationTreeWalker ----

func walkParent(w, el *com) *com {
	var out *com
	if w.callPP(twGetParentElement, unsafe.Pointer(el), unsafe.Pointer(&out)) != nil {
		return nil
	}
	return out
}

func walkFirstChild(w, el *com) *com {
	var out *com
	if w.callPP(twGetFirstChildElement, unsafe.Pointer(el), unsafe.Pointer(&out)) != nil {
		return nil
	}
	return out
}

func walkNextSibling(w, el *com) *com {
	var out *com
	if w.callPP(twGetNextSiblingElement, unsafe.Pointer(el), unsafe.Pointer(&out)) != nil {
		return nil
	}
	return out
}

func walkFirstChildCached(w, el, cr *com) *com {
	var out *com
	if w.callPPP(twGetFirstChildElementBuildCache, unsafe.Pointer(el), unsafe.Pointer(cr), unsafe.Pointer(&out)) != nil {
		return nil
	}
	return out
}

func walkNextSiblingCached(w, el, cr *com) *com {
	var out *com
	if w.callPPP(twGetNextSiblingElementBuildCache, unsafe.Pointer(el), unsafe.Pointer(cr), unsafe.Pointer(&out)) != nil {
		return nil
	}
	return out
}
